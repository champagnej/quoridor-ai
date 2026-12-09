// Exact 9x9 Quoridor solver for puzzle building: win / loss / no-forced-win for every pawn placement of a fence
// layout, by retrograde analysis over 81-bit sets. Fence moves look up the layouts one fence deeper, so it is exact
// when few fences are left in hand (2 or 3 in total). No search heuristics and no depth limit.
//
// Build:  csc /optimize+ /out:solver.exe Solver.cs
// Run:    solver.exe [minFences minMoves maxMoves limitSeconds scan|back|exact sides(1|2) minThought] < candidates.txt > puzzles.txt
//         Every output position has a fence trap (see FindTrap) when the defender holds a fence. back keeps only
//         puzzles that start with a step away from the goal, with the pawns close.
//         scan moves the pawns near the game's squares; exact traces only the position given.
// Input line:  id p0 p1 side walls0 walls1 goalRow0 goalRow1 f,f,f   (fence ids: 0-63 horizontal, 64-127 vertical)
// Move codes:  0-80 pawn target cell, 81 + fence id.
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Text;
using System.Threading.Tasks;

struct B {
    public ulong L, H;
    public B(ulong l, ulong h) { L = l; H = h; }
    public static B Bit(int i) { return i < 64 ? new B(1UL << i, 0) : new B(0, 1UL << (i - 64)); }
    public bool Has(int i) { return i < 64 ? (L >> i & 1) != 0 : (H >> (i - 64) & 1) != 0; }
    public static B operator &(B a, B b) { return new B(a.L & b.L, a.H & b.H); }
    public static B operator |(B a, B b) { return new B(a.L | b.L, a.H | b.H); }
    public static B operator ~(B a) { return new B(~a.L, ~a.H & 0x1FFFFUL); }
    public B Up(int n) { return new B(L << n, ((H << n) | (L >> (64 - n))) & 0x1FFFFUL); }
    public B Down(int n) { return new B((L >> n) | (H << (64 - n)), H >> n); }
    public bool Any { get { return (L | H) != 0; } }
}

// One fence layout: where a pawn can step from each cell, and which cells still reach each goal.
class Board {
    public readonly byte[] open = new byte[81];   // bit 0 up, 1 down, 2 left, 3 right
    public static readonly int[] Delta = { -9, 9, -1, 1 };

    public Board() {
        for (int c = 0; c < 81; c++)
            open[c] = (byte)((c >= 9 ? 1 : 0) | (c < 72 ? 2 : 0) | (c % 9 > 0 ? 4 : 0) | (c % 9 < 8 ? 8 : 0));
    }
    public Board(Board o) { Array.Copy(o.open, open, 81); }

    public void Place(int id) {
        bool v = id >= 64;
        int slot = id % 64, a = slot / 8 * 9 + slot % 8;
        int along = v ? 9 : 1, across = v ? 1 : 9;
        int fwd = v ? 8 : 2, back = v ? 4 : 1;
        open[a] &= (byte)~fwd; open[a + along] &= (byte)~fwd;
        open[a + across] &= (byte)~back; open[a + along + across] &= (byte)~back;
    }

    public int[] Distances(int goalRow) {
        int[] d = new int[81], q = new int[81];
        for (int i = 0; i < 81; i++) d[i] = 999;
        int tail = 0;
        for (int c = goalRow * 9; c < goalRow * 9 + 9; c++) { d[c] = 0; q[tail++] = c; }
        for (int head = 0; head < tail; head++) {
            int c = q[head];
            for (int k = 0; k < 4; k++) {
                if ((open[c] & (1 << k)) == 0) continue;
                int n = c + Delta[k];
                if (d[n] != 999) continue;
                d[n] = d[c] + 1;
                q[tail++] = n;
            }
        }
        return d;
    }

    public int PawnMoves(int from, int other, int[] outMoves) {
        int count = 0;
        for (int d = 0; d < 4; d++) {
            int bit = 1 << d;
            if ((open[from] & bit) == 0) continue;
            int n = from + Delta[d];
            if (n != other) outMoves[count++] = n;
            else if ((open[other] & bit) != 0) outMoves[count++] = other + Delta[d];
            else {
                int across = d < 2 ? 2 : 0;
                if ((open[other] & (1 << across)) != 0) outMoves[count++] = other + Delta[across];
                if ((open[other] & (2 << across)) != 0) outMoves[count++] = other + Delta[across + 1];
            }
        }
        return count;
    }
}

// win[t][p0] / loss[t][p0] = the set of p1 squares where side t, to move, wins / loses.
class Table {
    public B[] w0 = new B[81], l0 = new B[81], w1 = new B[81], l1 = new B[81];
    public bool Win(int t, int p0, int p1) { return (t == 0 ? w0 : w1)[p0].Has(p1); }
    public bool Loss(int t, int p0, int p1) { return (t == 0 ? l0 : l1)[p0].Has(p1); }
}

struct Key : IEquatable<Key> {
    public ulong h, v; public int walls;
    public bool Equals(Key o) { return h == o.h && v == o.v && walls == o.walls; }
    public override int GetHashCode() { return (h * 0x9E3779B97F4A7C15UL ^ v * 0xC2B2AE3D27D4EB4FUL ^ (ulong)walls).GetHashCode(); }
}

class Solver {
    readonly int[] goalRow = new int[2];
    readonly B g0, g1;
    readonly ConcurrentDictionary<Key, Table> tables = new ConcurrentDictionary<Key, Table>();
    readonly ConcurrentDictionary<Key, byte[]> dists = new ConcurrentDictionary<Key, byte[]>();
    public const int Threads = 3;
    public readonly Stopwatch clock = Stopwatch.StartNew();
    public long limitMs = 600000;
    public const int MaxTables = 110000;   // about 2 GB at most

    public Solver(int row0, int row1) {
        goalRow[0] = row0; goalRow[1] = row1;
        for (int c = 0; c < 9; c++) { g0 = g0 | B.Bit(row0 * 9 + c); g1 = g1 | B.Bit(row1 * 9 + c); }
    }

    public static bool Fits(ulong h, ulong v, int id) {
        int s = id % 64, r = s / 8, c = s % 8;
        ulong bit = 1UL << s;
        if (((h | v) & bit) != 0) return false;
        if (id < 64) return !(c > 0 && (h >> (s - 1) & 1) != 0) && !(c < 7 && (h >> (s + 1) & 1) != 0);
        return !(r > 0 && (v >> (s - 8) & 1) != 0) && !(r < 7 && (v >> (s + 8) & 1) != 0);
    }

    static void Reach(Board b, int goalRow, out B set) {
        int[] d = b.Distances(goalRow);
        set = new B();
        for (int c = 0; c < 81; c++) if (d[c] < 999) set = set | B.Bit(c);
    }

    // Fence successors of one side: some move wins, every move loses, there is a move.
    class Ext {
        public B[] win = new B[81], allWin = new B[81], has = new B[81];
        public Ext() { for (int i = 0; i < 81; i++) allWin[i] = ~new B(); }
    }

    Ext External(ulong h, ulong v, Board board, int w0, int w1, int t) {
        Ext e = new Ext();
        if ((t == 0 ? w0 : w1) == 0) return e;
        for (int id = 0; id < 128; id++) {
            if (!Fits(h, v, id)) continue;
            ulong nh = h, nv = v;
            if (id < 64) nh |= 1UL << id; else nv |= 1UL << (id - 64);
            Board nb = new Board(board);
            nb.Place(id);
            B r0, r1;
            Reach(nb, goalRow[0], out r0);
            Reach(nb, goalRow[1], out r1);
            Table c = Solve(nh, nv, nb, t == 0 ? w0 - 1 : w0, t == 1 ? w1 - 1 : w1);
            B[] cw = t == 0 ? c.w1 : c.w0, cl = t == 0 ? c.l1 : c.l0;
            for (int p0 = 0; p0 < 81; p0++) {
                if (!r0.Has(p0)) continue;
                e.win[p0] = e.win[p0] | (cl[p0] & r1);
                e.allWin[p0] = e.allWin[p0] & (cw[p0] | ~r1);
                e.has[p0] = e.has[p0] | r1;
            }
        }
        return e;
    }

    // Every layout reachable from this one is solved deepest first, a few at a time, so lookups never recurse far.
    public void Prefill(ulong h, ulong v, Board board, int w0, int w1, bool distances) {
        List<List<Key>> levels = new List<List<Key>>();
        List<Key> level = new List<Key> { new Key { h = h, v = v, walls = w0 * 16 + w1 } };
        int total = 1;
        while (level.Count > 0) {
            levels.Add(level);
            HashSet<Key> next = new HashSet<Key>();
            foreach (Key k in level)
                for (int side = 0; side < 2; side++) {
                    if ((side == 0 ? k.walls / 16 : k.walls % 16) == 0) continue;
                    for (int id = 0; id < 128; id++) {
                        if (!Fits(k.h, k.v, id)) continue;
                        Key c = new Key { h = k.h, v = k.v, walls = k.walls - (side == 0 ? 16 : 1) };
                        if (id < 64) c.h |= 1UL << id; else c.v |= 1UL << (id - 64);
                        next.Add(c);
                    }
                    if (total + next.Count > MaxTables) throw new TimeoutException();
                }
            total += next.Count;
            level = new List<Key>(next);
        }
        ParallelOptions options = new ParallelOptions { MaxDegreeOfParallelism = Threads };
        for (int depth = levels.Count - 1; depth > 0; depth--) {
            try {
                Parallel.ForEach(levels[depth], options, k => {
                    Board b = new Board();
                    for (ulong x = k.h; x != 0; x &= x - 1) b.Place(Low(x));
                    for (ulong x = k.v; x != 0; x &= x - 1) b.Place(64 + Low(x));
                    if (distances) Dist(k.h, k.v, b, k.walls / 16, k.walls % 16);
                    else Solve(k.h, k.v, b, k.walls / 16, k.walls % 16);
                });
            } catch (AggregateException) { throw new TimeoutException(); }
        }
    }

    public Table Solve(ulong h, ulong v, Board board, int w0, int w1) {
        Key key = new Key { h = h, v = v, walls = w0 * 16 + w1 };
        Table t;
        if (tables.TryGetValue(key, out t)) return t;
        if (clock.ElapsedMilliseconds > limitMs || tables.Count > MaxTables) throw new TimeoutException();
        Ext e0 = External(h, v, board, w0, w1, 0), e1 = External(h, v, board, w0, w1, 1);
        t = Retrograde(board, e0, e1);
        tables[key] = t;
        return t;
    }

    Table Retrograde(Board board, Ext e0, Ext e1) {
        Table t = new Table();
        byte[] open = board.open;
        B[] can = new B[4];
        for (int c = 0; c < 81; c++)
            for (int d = 0; d < 4; d++)
                if ((open[c] & (1 << d)) != 0) can[d] = can[d] | B.Bit(c);
        // Jumps, found once: when the two pawns are neighbours.
        int[] jumps = new int[81 * 4 * 3];
        for (int i = 0; i < jumps.Length; i++) jumps[i] = -1;
        int[] buf = new int[8];
        for (int from = 0; from < 81; from++)
            for (int d = 0; d < 4; d++) {
                if ((open[from] & (1 << d)) == 0) continue;
                int other = from + Board.Delta[d], k = (from * 4 + d) * 3;
                if ((open[other] & (1 << d)) != 0) jumps[k] = other + Board.Delta[d];
                else {
                    int across = d < 2 ? 2 : 0, n = 0;
                    if ((open[other] & (1 << across)) != 0) jumps[k + n++] = other + Board.Delta[across];
                    if ((open[other] & (2 << across)) != 0) jumps[k + n++] = other + Board.Delta[across + 1];
                }
            }
        B none = new B(), all = ~none;
        bool changed = true;
        while (changed) {
            changed = false;
            // Side 0 to move.
            for (int p0 = 0; p0 < 81; p0++) {
                if (g0.Has(p0)) continue;
                B valid = ~g1 & ~B.Bit(p0);
                B win = e0.win[p0], aw = e0.allWin[p0], has = e0.has[p0];
                for (int d = 0; d < 4; d++) {
                    if ((open[p0] & (1 << d)) == 0) continue;
                    int n = p0 + Board.Delta[d];
                    B nb = B.Bit(n), notN = ~nb;
                    has = has | notN;
                    if (g0.Has(n)) { win = win | notN; aw = aw & nb; }
                    else { win = win | (t.l1[n] & notN); aw = aw & (t.w1[n] | nb); }
                    // p1 stands on n: jump.
                    int k = (p0 * 4 + d) * 3;
                    for (int j = 0; j < 3 && jumps[k + j] >= 0; j++) {
                        int to = jumps[k + j];
                        has = has | nb;
                        if (g0.Has(to)) { win = win | nb; aw = aw & notN; }
                        else {
                            if (t.l1[to].Has(n)) win = win | nb;
                            if (!t.w1[to].Has(n)) aw = aw & notN;
                        }
                    }
                }
                B nw = win & valid, nl = aw & has & valid & ~win;
                if (nw.L != t.w0[p0].L || nw.H != t.w0[p0].H || nl.L != t.l0[p0].L || nl.H != t.l0[p0].H) {
                    t.w0[p0] = nw; t.l0[p0] = nl; changed = true;
                }
            }
            // Side 1 to move: the whole set of p1 squares moves at once.
            for (int p0 = 0; p0 < 81; p0++) {
                if (g0.Has(p0)) continue;
                B valid = ~g1 & ~B.Bit(p0);
                B win = e1.win[p0], aw = e1.allWin[p0], has = e1.has[p0];
                B wonTarget = t.l0[p0] | g1, safeTarget = t.w0[p0] & ~g1;
                for (int d = 0; d < 4; d++) {
                    int delta = Board.Delta[d];
                    int adj = p0 - delta;   // p1 here would step onto p0
                    bool adjOk = adj >= 0 && adj < 81 && (open[adj] & (1 << d)) != 0 && adj + delta == p0;
                    B m = can[d];
                    if (adjOk) m = m & ~B.Bit(adj);
                    B wt = delta < 0 ? wonTarget.Up(-delta) : wonTarget.Down(delta);
                    B st = delta < 0 ? safeTarget.Up(-delta) : safeTarget.Down(delta);
                    win = win | (m & wt);
                    aw = aw & (~m | st);
                    has = has | m;
                    if (adjOk) {
                        int k = (adj * 4 + d) * 3;
                        B ab = B.Bit(adj);
                        for (int j = 0; j < 3 && jumps[k + j] >= 0; j++) {
                            int to = jumps[k + j];
                            has = has | ab;
                            if (g1.Has(to)) { win = win | ab; aw = aw & ~ab; }
                            else {
                                if (t.l0[p0].Has(to)) win = win | ab;
                                if (!t.w0[p0].Has(to)) aw = aw & ~ab;
                            }
                        }
                    }
                }
                B nw = win & valid, nl = aw & has & valid & ~win;
                if (nw.L != t.w1[p0].L || nw.H != t.w1[p0].H || nl.L != t.l1[p0].L || nl.H != t.l1[p0].H) {
                    t.w1[p0] = nw; t.l1[p0] = nl; changed = true;
                }
            }
        }
        return t;
    }

    // Plies to the end with best play (winner hurries, loser holds out), for the defender's most stubborn reply.
    byte[] Dist(ulong h, ulong v, Board board, int w0, int w1) {
        Key key = new Key { h = h, v = v, walls = w0 * 16 + w1 };
        byte[] d;
        if (dists.TryGetValue(key, out d)) return d;
        if (clock.ElapsedMilliseconds > limitMs || dists.Count > MaxTables) throw new TimeoutException();
        Table t = Solve(h, v, board, w0, w1);
        d = new byte[13122];
        for (int i = 0; i < d.Length; i++) d[i] = 255;
        int[] extMin = new int[13122], extMax = new int[13122];
        for (int i = 0; i < 13122; i++) { extMin[i] = 255; extMax[i] = 0; }
        for (int side = 0; side < 2; side++) {
            if ((side == 0 ? w0 : w1) == 0) continue;
            for (int id = 0; id < 128; id++) {
                if (!Fits(h, v, id)) continue;
                ulong nh = h, nv = v;
                if (id < 64) nh |= 1UL << id; else nv |= 1UL << (id - 64);
                Board nb = new Board(board);
                nb.Place(id);
                B r0, r1;
                Reach(nb, goalRow[0], out r0);
                Reach(nb, goalRow[1], out r1);
                int c0 = side == 0 ? w0 - 1 : w0, c1 = side == 1 ? w1 - 1 : w1;
                Table ct = Solve(nh, nv, nb, c0, c1);
                byte[] cd = Dist(nh, nv, nb, c0, c1);
                B[] cl = side == 0 ? ct.l1 : ct.l0, cw = side == 0 ? ct.w1 : ct.w0;
                for (int p0 = 0; p0 < 81; p0++) {
                    if (!r0.Has(p0)) continue;
                    B lost = cl[p0] & r1, won = cw[p0] & r1;
                    int b0 = p0 * 162;
                    for (int half = 0; half < 2; half++) {
                        int off = half * 64;
                        for (ulong x = half == 0 ? lost.L : lost.H; x != 0; x &= x - 1) {
                            int k = b0 + (off + Low(x)) * 2, i = k + side, j = k + 1 - side;
                            if (cd[j] < extMin[i]) extMin[i] = cd[j];
                        }
                        for (ulong x = half == 0 ? won.L : won.H; x != 0; x &= x - 1) {
                            int k = b0 + (off + Low(x)) * 2, i = k + side, j = k + 1 - side;
                            if (cd[j] > extMax[i]) extMax[i] = cd[j];
                        }
                    }
                }
            }
        }
        // Distances in increasing order: a winner takes the first lost child, a loser waits for its last child.
        int[] buf = new int[8];
        int[] head = new int[13122], next = new int[13122 * 8], from = new int[13122 * 8];
        int edges = 0;
        for (int i = 0; i < 13122; i++) head[i] = -1;
        List<int>[] bucket = new List<int>[256];
        for (int i = 0; i < 256; i++) bucket[i] = new List<int>();
        int[] left = new int[13122], far = new int[13122];
        bool[] wins = new bool[13122];
        for (int p0 = 0; p0 < 81; p0++)
            for (int p1 = 0; p1 < 81; p1++)
                for (int s = 0; s < 2; s++) {
                    if (!t.Win(s, p0, p1) && !t.Loss(s, p0, p1)) continue;
                    int i = (p0 * 81 + p1) * 2 + s;
                    int n = board.PawnMoves(s == 0 ? p0 : p1, s == 0 ? p1 : p0, buf);
                    bool win = t.Win(s, p0, p1), goal = false;
                    wins[i] = win;
                    far[i] = extMax[i];
                    for (int k = 0; k < n; k++) {
                        int to = buf[k];
                        if ((s == 0 ? g0 : g1).Has(to)) { goal = true; continue; }
                        int q0 = s == 0 ? to : p0, q1 = s == 1 ? to : p1;
                        if (win && !t.Loss(1 - s, q0, q1)) continue;
                        int j = (q0 * 81 + q1) * 2 + (1 - s);
                        from[edges] = i; next[edges] = head[j]; head[j] = edges++;
                        left[i]++;
                    }
                    if (goal) bucket[1].Add(i);
                    else if (win) { if (extMin[i] < 254) bucket[extMin[i] + 1].Add(i); }
                    else if (left[i] == 0 && far[i] < 254) bucket[far[i] + 1].Add(i);
                }
        for (int depth = 1; depth < 255; depth++)
            for (int at = 0; at < bucket[depth].Count; at++) {
                int j = bucket[depth][at];
                if (d[j] != 255) continue;
                d[j] = (byte)depth;
                for (int e = head[j]; e >= 0; e = next[e]) {
                    int i = from[e];
                    if (wins[i]) { if (depth < 254) bucket[depth + 1].Add(i); continue; }
                    if (depth > far[i]) far[i] = depth;
                    if (--left[i] == 0 && far[i] < 254) bucket[far[i] + 1].Add(i);
                }
            }
        dists[key] = d;
        return d;
    }

    static int Low(ulong x) { return Index[(x & (0UL - x)) * 0x03F79D71B4CB0A89UL >> 58]; }
    static readonly int[] Index = BuildIndex();
    static int[] BuildIndex() {
        int[] t = new int[64];
        for (int i = 0; i < 64; i++) t[(1UL << i) * 0x03F79D71B4CB0A89UL >> 58] = i;
        return t;
    }

    // ---- positions and lines ----
    public class Pos {
        public ulong h, v; public Board board; public int[] p = new int[2], walls = new int[2]; public int side;
        public Pos Clone() {
            Pos c = new Pos { h = h, v = v, board = new Board(board), side = side };
            p.CopyTo(c.p, 0); walls.CopyTo(c.walls, 0);
            return c;
        }
        public void Play(int move) {
            if (move < 81) p[side] = move;
            else {
                int id = move - 81;
                if (id < 64) h |= 1UL << id; else v |= 1UL << (id - 64);
                board.Place(id);
                walls[side]--;
            }
            side = 1 - side;
        }
    }

    public List<int> Legal(Pos s) {
        List<int> moves = new List<int>();
        int[] buf = new int[8];
        int n = s.board.PawnMoves(s.p[s.side], s.p[1 - s.side], buf);
        for (int k = 0; k < n; k++) moves.Add(buf[k]);
        if (s.walls[s.side] > 0)
            for (int id = 0; id < 128; id++) {
                if (!Fits(s.h, s.v, id)) continue;
                Board nb = new Board(s.board);
                nb.Place(id);
                if (nb.Distances(goalRow[0])[s.p[0]] < 999 && nb.Distances(goalRow[1])[s.p[1]] < 999) moves.Add(81 + id);
            }
        return moves;
    }

    // +1 the side to move wins, -1 it loses, 0 neither can force it.
    public int Value(Pos s) {
        Table t = Solve(s.h, s.v, s.board, s.walls[0], s.walls[1]);
        return t.Win(s.side, s.p[0], s.p[1]) ? 1 : t.Loss(s.side, s.p[0], s.p[1]) ? -1 : 0;
    }

    public bool Wins(Pos s, int move) {
        if (move < 81 && (s.side == 0 ? g0 : g1).Has(move)) return true;
        Pos c = s.Clone();
        c.Play(move);
        return Value(c) == -1;
    }

    public int GoalRow(int side) { return goalRow[side]; }

    public int OwnDistance(Pos s, int side) { return s.board.Distances(goalRow[side])[s.p[side]]; }

    // Plies to the end of a won or lost position with best play on both sides.
    public int Plies(Pos s) {
        return Dist(s.h, s.v, s.board, s.walls[0], s.walls[1])[(s.p[0] * 81 + s.p[1]) * 2 + s.side];
    }

    // A cheap first test before any distances: one winning move, and not a plain step toward the goal.
    public bool OnlyOne(Pos s) {
        int found = -1;
        foreach (int m in Legal(s)) {
            if (!Wins(s, m)) continue;
            if (found >= 0) return false;
            found = m;
        }
        if (found < 0) return false;
        if (found >= 81) return true;
        Pos c = s.Clone();
        c.Play(found);
        return OwnDistance(c, s.side) >= OwnDistance(s, s.side);
    }

    public int Winners(Pos s) {
        int n = 0;
        foreach (int m in Legal(s)) if (Wins(s, m)) n++;
        return n;
    }

    // The best defence, ranked as src/js/best-line.js does it: never a move that lengthens its own road while
    // another exists, then longest to lose, then the best path count (the winner's road minus its own), then the
    // fewest fastest answers, then the fewest winning answers, then a step.
    public int Defend(Pos s) {
        int def = s.side, solver = 1 - def;
        List<int> longest = new List<int>();
        int most = -1, here = OwnDistance(s, def);
        List<int> all = Legal(s), onward = new List<int>();
        foreach (int m in all) {
            Pos c = s.Clone();
            c.Play(m);
            if (OwnDistance(c, def) <= here) onward.Add(m);
        }
        foreach (int m in onward.Count > 0 ? onward : all) {
            if (m < 81 && (def == 0 ? g0 : g1).Has(m)) return -1;   // would mean the position is not lost
            Pos c = s.Clone();
            c.Play(m);
            int plies = Plies(c);
            if (plies > most) { most = plies; longest.Clear(); }
            if (plies == most) longest.Add(m);
        }
        int best = -1; long bestKey = long.MinValue;
        foreach (int m in longest) {
            Pos c = s.Clone();
            c.Play(m);
            long margin = OwnDistance(c, solver) - OwnDistance(c, def);
            int wins = 0, fastest = 0;
            if (longest.Count > 1)
                foreach (int answer in Legal(c)) {
                    if (!Wins(c, answer)) continue;
                    wins++;
                    int plies = 1;
                    if (!(answer < 81 && (solver == 0 ? g0 : g1).Has(answer))) {
                        Pos after = c.Clone();
                        after.Play(answer);
                        plies += Plies(after);
                    }
                    if (plies == most) fastest++;
                }
            long key = margin * 100000000L - fastest * 100000L - wins * 10L + (m < 81 ? 1 : 0);
            if (key > bestKey) { bestKey = key; best = m; }
        }
        return best;
    }

    // The quickest win; among equals, the one that gets closest to the goal.
    public int Attack(Pos s) {
        int me = s.side, best = -1; long bestKey = long.MaxValue;
        foreach (int m in Legal(s)) {
            if (m < 81 && (me == 0 ? g0 : g1).Has(m)) return m;
            if (!Wins(s, m)) continue;
            Pos c = s.Clone();
            c.Play(m);
            long key = Plies(c) * 10000L + OwnDistance(c, me) * 10 + (m >= 81 ? 5 : 0);
            if (key < bestKey) { bestKey = key; best = m; }
        }
        return best;
    }
}

class Program {
    static int sides = 2, minThought = 2;
    static bool back = false;
    static void Main(string[] args) {
        int minFences = args.Length > 0 ? int.Parse(args[0]) : 2;
        int minMoves = args.Length > 1 ? int.Parse(args[1]) : 3;
        int maxMoves = args.Length > 2 ? int.Parse(args[2]) : 5;
        long limit = args.Length > 3 ? long.Parse(args[3]) * 1000 : 600000;
        bool exact = args.Length > 4 && args[4] == "exact";
        back = args.Length > 4 && args[4] == "back";
        if (args.Length > 5) sides = int.Parse(args[5]);
        if (args.Length > 6) minThought = int.Parse(args[6]);
        try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal; } catch (Exception) { }
        string line;
        while ((line = Console.In.ReadLine()) != null) {
            string[] a = line.Trim().Split(' ');
            if (a.Length < 8) continue;
            Solver solver = new Solver(int.Parse(a[6]), int.Parse(a[7]));
            solver.limitMs = limit;
            Solver.Pos s = new Solver.Pos { board = new Board() };
            s.p[0] = int.Parse(a[1]); s.p[1] = int.Parse(a[2]); s.side = int.Parse(a[3]);
            s.walls[0] = int.Parse(a[4]); s.walls[1] = int.Parse(a[5]);
            if (a.Length > 8)
                foreach (string f in a[8].Split(',')) {
                    int id = int.Parse(f);
                    if (id < 64) s.h |= 1UL << id; else s.v |= 1UL << (id - 64);
                    s.board.Place(id);
                }
            try {
                if (!exact) Scan(solver, a[0], s, minFences, minMoves, maxMoves);
                else {
                    Info info;
                    string row = Trace(solver, a[0], s, minFences, minMoves, maxMoves, out info);
                    Console.WriteLine(row == null ? a[0] + " skip none" : row + " " + info);
                }
            }
            catch (TimeoutException) { Console.WriteLine(a[0] + " skip timeout"); }
            Console.Out.Flush();
        }
    }

    // One solve covers every placement of the two pawns on a board, so look over all of them for the squares that
    // make the best puzzles, with either side to move. The side to move is behind in the plain race (walking loses).
    static void Scan(Solver solver, string id, Solver.Pos game, int minFences, int minMoves, int maxMoves) {
        int mine = game.walls[game.side], theirs = game.walls[1 - game.side];
        int found = 0;
        for (int flip = 0; flip < sides; flip++) {
            int me = flip == 0 ? game.side : 1 - game.side;
            Solver.Pos s = game.Clone();
            s.side = me;
            s.walls[me] = mine; s.walls[1 - me] = theirs;
            solver.Prefill(s.h, s.v, s.board, s.walls[0], s.walls[1], false);
            int[] d0 = s.board.Distances(solver.GoalRow(0)), d1 = s.board.Distances(solver.GoalRow(1));
            List<int[]> pairs = new List<int[]>();
            for (int p0 = 0; p0 < 81; p0++)
                for (int p1 = 0; p1 < 81; p1++) {
                    if (p0 == p1 || d0[p0] >= 999 || d1[p1] >= 999) continue;
                    int near = Apart(p0, game.p[0]) + Apart(p1, game.p[1]);
                    int my = me == 0 ? d0[p0] : d1[p1], opp = me == 0 ? d1[p1] : d0[p0];
                    if (back) { if (my < 3 || opp < 3 || my - opp < -2 || my - opp > 12 || Apart(p0, p1) > 3) continue; }
                    // Against a held fence being ahead in steps does not win by itself, so those squares count too.
                    else if (my < 4 || opp < 3 || my - opp < (theirs > 0 ? -3 : 1) || my - opp > 12) continue;
                    pairs.Add(new int[] { near, p0, p1 });
                }
            pairs.Sort((x, y) => x[0] != y[0] ? x[0] - y[0] : x[1] != y[1] ? x[1] - y[1] : x[2] - y[2]);
            List<KeyValuePair<int, string>> rows = new List<KeyValuePair<int, string>>();
            int tried = 0, looked = 0;
            bool measured = false;
            Stopwatch search = Stopwatch.StartNew();
            foreach (int[] pair in pairs) {
                if (looked > (back ? 6000 : 2500) || search.ElapsedMilliseconds > 15000 || tried >= 80) break;
                s.p[0] = pair[1]; s.p[1] = pair[2];
                if (solver.Value(s) != 1) continue;
                looked++;
                if (!solver.OnlyOne(s)) continue;
                if (back && !StepsBack(solver, s)) continue;
                if (!measured) {
                    solver.Prefill(s.h, s.v, s.board, s.walls[0], s.walls[1], true);
                    measured = true;
                    search.Restart();
                }
                Info info;
                string row = Trace(solver, id, s, minFences, minMoves, maxMoves, out info);
                if (row == null) continue;
                tried++;
                string[] r = row.Split(' ');
                // Prefer more moves that need thought, then more fences, then more tempting wrong fences.
                int score = int.Parse(r[r.Length - 1]) * 200 + int.Parse(r[3]) * 100 + int.Parse(r[2]) * 40 +
                    Math.Min(Tempting(solver, s), 40) * 4 + info.kind * 120 + (info.odd ? 150 : 0) +
                    (info.backStep && info.costlyJump ? 700 : info.theirJump ? 100 : 0) + Math.Min(info.plies, 40) * 4 - pair[0];
                // The position goes in place of the trailing thought count.
                rows.Add(new KeyValuePair<int, string>(score, row.Substring(0, row.LastIndexOf(' ')) + " " + s.p[0] + " " +
                    s.p[1] + " " + s.side + " " + s.walls[0] + " " + s.walls[1] + " " + info + " " + score));
            }
            rows.Sort((x, y) => y.Key - x.Key);
            HashSet<string> firsts = new HashSet<string>();
            foreach (KeyValuePair<int, string> row in rows) {
                if (!firsts.Add(row.Value.Split(' ')[5].Split(',')[0])) continue;
                Console.WriteLine(row.Value);
                found++;
                if (firsts.Count >= 3) break;
            }
            Console.Out.Flush();
        }
        if (found == 0) Console.WriteLine(id + " skip none " + solver.clock.ElapsedMilliseconds);
    }

    // Fences that make the other side's road longer: the ones a player is drawn to.
    static int Tempting(Solver solver, Solver.Pos s) {
        int other = 1 - s.side, now = solver.OwnDistance(s, other), n = 0;
        foreach (int m in solver.Legal(s)) {
            if (m < 81) continue;
            Solver.Pos c = s.Clone();
            c.Play(m);
            if (solver.OwnDistance(c, other) > now) n++;
        }
        return n;
    }

    static int Apart(int a, int b) { return Math.Abs(a / 9 - b / 9) + Math.Abs(a % 9 - b % 9); }

    // The fences a "block their shortest path" habit would pick: a puzzle must not start with one.
    static bool ObviousBlock(Solver solver, Solver.Pos s, int move) {
        int other = 1 - s.side, now = solver.OwnDistance(s, other), mine = solver.OwnDistance(s, s.side);
        int bestGain = 0, bestNet = -999, moveGain = 0, moveNet = -999;
        foreach (int m in solver.Legal(s)) {
            if (m < 81) continue;
            Solver.Pos c = s.Clone();
            c.Play(m);
            int gain = solver.OwnDistance(c, other) - now, net = gain - (solver.OwnDistance(c, s.side) - mine);
            if (m == move) { moveGain = gain; moveNet = net; }
            if (gain > bestGain || gain == bestGain && net > bestNet) { bestGain = gain; bestNet = net; }
        }
        return bestGain > 0 && moveGain == bestGain && moveNet == bestNet;
    }

    // What makes a found line worth keeping.
    class Info {
        public int kind, turn, wrong, refute, plies;   // the fence trap
        public bool odd, backStep, costlyJump, theirJump;
        public override string ToString() {
            return kind + ":" + turn + ":" + wrong + ":" + refute + " " + (odd ? 1 : 0) + (backStep ? 1 : 0) +
                (costlyJump ? 1 : 0) + (theirJump ? 1 : 0) + " " + plies;
        }
    }

    // Is the only winning move a step away from the goal?
    static bool StepsBack(Solver solver, Solver.Pos s) {
        foreach (int m in solver.Legal(s)) {
            if (!solver.Wins(s, m)) continue;
            if (m >= 81) return false;
            Solver.Pos c = s.Clone();
            c.Play(m);
            return solver.OwnDistance(c, s.side) > solver.OwnDistance(s, s.side);
        }
        return false;
    }

    // A fence trap: a tempting wrong move that only a defender fence punishes. After it every pawn reply still leaves
    // the solver winning, and some fence reply makes the solver lose. kind 3: the right move too soon (it is a later
    // move of the solution), 2: the plain step forward or the biggest block, 1: another fence that adds 2 or more.
    static bool FindTrap(Solver solver, Solver.Pos s, int key, List<int> later, out int kind, out int wrong, out int refute) {
        kind = 0; wrong = -1; refute = -1;
        int me = s.side, them = 1 - me;
        if (s.walls[them] == 0) return false;
        int mine = solver.OwnDistance(s, me), theirs = solver.OwnDistance(s, them), bestGain = 0, bestNet = -999;
        List<int> legal = solver.Legal(s);
        int[] gain = new int[legal.Count], net = new int[legal.Count];
        for (int i = 0; i < legal.Count; i++) {
            Solver.Pos c = s.Clone();
            c.Play(legal[i]);
            gain[i] = solver.OwnDistance(c, them) - theirs;
            net[i] = gain[i] - (solver.OwnDistance(c, me) - mine);
            if (legal[i] >= 81 && (gain[i] > bestGain || gain[i] == bestGain && net[i] > bestNet)) { bestGain = gain[i]; bestNet = net[i]; }
        }
        for (int i = 0; i < legal.Count; i++) {
            int m = legal[i], k = 0;
            if (m == key) continue;
            if (later.Contains(m)) k = 3;
            else if (m < 81) { if (net[i] > 0) k = 2; }
            else if (bestGain > 0 && gain[i] == bestGain && net[i] == bestNet) k = 2;
            else if (gain[i] >= 2 && net[i] >= 1) k = 1;
            if (k <= kind || solver.Wins(s, m)) continue;
            Solver.Pos after = s.Clone();
            after.Play(m);
            int fence = -1, quickest = 999;
            bool pawn = false;
            foreach (int r in solver.Legal(after)) {
                if (r < 81 && solver.OwnDistance(after, them) > 0 && r / 9 == solver.GoalRow(them)) { pawn = true; break; }
                Solver.Pos a = after.Clone();
                a.Play(r);
                int value = solver.Value(a);
                if (value == 1) continue;
                if (r < 81) { pawn = true; break; }
                if (value != -1) continue;
                int plies = solver.Plies(a);
                if (plies < quickest) { quickest = plies; fence = r; }
            }
            if (!pawn && fence >= 0) { kind = k; wrong = m; refute = fence; }
        }
        return kind > 0;
    }

    // A puzzle: at each of the solver's turns exactly one legal move keeps a forced win. The counted part ends at the
    // last move that needs thought (a fence, or a step that does not shorten the solver's road).
    static string Trace(Solver solver, string id, Solver.Pos start, int minFences, int minMoves, int maxMoves, out Info info) {
        info = new Info();
        Solver.Pos s = start.Clone();
        int me = s.side;
        if (solver.Value(s) != 1) return null;
        List<int> line = new List<int>();
        List<int> winners = new List<int>();   // winning moves at each solver turn
        int counted = 0, fences = 0, fencesCounted = 0, legalFirst = 0, thought = 0;
        for (int turn = 0; turn < maxMoves + 1; turn++) {
            List<int> legal = solver.Legal(s);
            int found = -1, n = 0;
            foreach (int m in legal) {
                if (!solver.Wins(s, m)) continue;
                found = m;
                if (++n > 1) break;
            }
            if (turn == 0) legalFirst = legal.Count;
            if (n != 1) break;
            int before = solver.OwnDistance(s, me);
            Solver.Pos next = s.Clone();
            next.Play(found);
            bool key = found >= 81 || solver.OwnDistance(next, me) >= before;
            if (turn == 0 && (!key || found >= 81 && ObviousBlock(solver, s, found))) return null;
            if (found >= 81) fences++;
            if (key) { counted = turn + 1; fencesCounted = fences; thought++; }
            line.Add(found);
            if (found < 81 && solver.OwnDistance(next, me) == 0) break;
            // Cheap exits before paying for the defender's distances.
            if (turn == 0 && fences + (s.walls[me] - (found >= 81 ? 1 : 0)) < minFences) return null;
            if (turn == maxMoves) break;
            int reply = solver.Defend(next);
            if (reply < 0) break;
            line.Add(reply);
            next.Play(reply);
            s = next;
        }
        // One move that needs thought is a "find the move" question, not a tactic.
        if (counted < minMoves || counted > maxMoves || fencesCounted < minFences || thought < minThought) return null;
        // Finish the game so the app can replay the whole win: solver's quickest winning move, stubborn replies.
        List<int> full = line.GetRange(0, 2 * counted - 1);
        Solver.Pos p = start.Clone();
        foreach (int m in full) p.Play(m);
        for (int guard = 0; guard < 80; guard++) {
            if (solver.OwnDistance(p, me) == 0) break;
            int reply = solver.Defend(p);
            if (reply < 0) return null;
            full.Add(reply);
            p.Play(reply);
            int best = solver.Attack(p);
            if (best < 0) return null;
            full.Add(best);
            p.Play(best);
        }
        if (solver.OwnDistance(p, me) != 0) return null;
        info.plies = solver.Plies(start);
        // The traps at the asked turns, and the shape of the line.
        Solver.Pos at = start.Clone();
        for (int i = 0; i < full.Count; i++) {
            int move = full[i];
            Solver.Pos after = at.Clone();
            after.Play(move);
            if (i % 2 == 0 && i / 2 < counted) {
                List<int> later = new List<int>();
                for (int j = i + 2; j < 2 * counted - 1; j += 2) later.Add(full[j]);
                int kind, wrong, refute;
                if (FindTrap(solver, at, move, later, out kind, out wrong, out refute) && kind > info.kind) {
                    info.kind = kind; info.turn = i / 2; info.wrong = wrong; info.refute = refute;
                }
                if (move < 81 && solver.OwnDistance(after, me) > solver.OwnDistance(at, me)) info.backStep = true;
                if (i == 0) info.odd = move < 81 ? solver.OwnDistance(after, me) >= solver.OwnDistance(at, me)
                    : solver.OwnDistance(after, 1 - me) == solver.OwnDistance(at, 1 - me);
            }
            if (i % 2 == 1 && move < 81 && Apart(move, at.p[1 - me]) > 1) {
                info.theirJump = true;
                if (solver.OwnDistance(after, 1 - me) >= solver.OwnDistance(at, 1 - me)) info.costlyJump = true;
            }
            at = after;
        }
        if (start.walls[1 - me] > 0 && info.kind == 0) return null;
        StringBuilder sb = new StringBuilder(id);
        sb.Append(" ok ").Append(counted).Append(' ').Append(fencesCounted).Append(' ').Append(legalFirst - 1).Append(' ');
        sb.Append(string.Join(",", full)).Append(' ').Append(solver.clock.ElapsedMilliseconds).Append(' ').Append(thought);
        return sb.ToString();
    }
}
