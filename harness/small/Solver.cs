// Exact solver and puzzle finder for small Quoridor boards (up to 7x7), far-row goals.
//
// For one fence layout from bot self-play and one pair of fence hands, it solves every pawn placement, both sides to
// move, and every fence that can still go down: layers of (fences added, who added them), solved from the fullest back
// by retrograde analysis. Values are distances with best play, as in src/js/best-line.js. Then it scans the root layer
// for tactics: one winning move at each asked turn, replies by the best-line.js defense rule, and a tempting wrong
// move that only a defender fence punishes.
//
// This is the finder only. harness/small/build.js proves every keeper again with the app's own best-line.js.
//
// Build:  csc /optimize+ /platform:x64 /out:small.exe Solver.cs
// Run:    small.exe < frames.txt > candidates.txt
// Input:  id rows cols whiteFences blackFences f,f,f      (fence ids as src/js/engine-any.js: horizontal, then vertical)
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Text;

class Frame {
    public const sbyte NONE = 127;
    public int rows, cols, cells, stride, slots, a, b, K;
    public byte[] rootOpen;
    public List<int> free = new List<int>();     // fence ids still free at the root, ascending
    public bool[,] clash;
    int[] delta;

    public class Layout {
        public int[] set;                        // indices into free, ascending
        public ulong reach0, reach1;
        public int[] child;                      // index in the next level, or -1
        public sbyte[] block;                    // the tables, one per number of fences White used (i - lo)
        public int offset;
    }
    public List<Layout>[] level;

    public Frame(int rows, int cols, int a, int b, List<int> placed) {
        this.rows = rows; this.cols = cols; this.a = a; this.b = b; K = a + b;
        cells = rows * cols; stride = cols - 1; slots = (rows - 1) * stride;
        delta = new int[] { -cols, cols, -1, 1 };
        rootOpen = new byte[cells];
        for (int r = 0; r < rows; r++) for (int c = 0; c < cols; c++)
            rootOpen[r * cols + c] = (byte)((r > 0 ? 1 : 0) | (r < rows - 1 ? 2 : 0) | (c > 0 ? 4 : 0) | (c < cols - 1 ? 8 : 0));
        bool[] used = new bool[2 * slots];
        foreach (int f in placed) {
            Close(rootOpen, f);
            used[f] = true;
            foreach (int g in Conflicts(f)) used[g] = true;
        }
        for (int f = 0; f < 2 * slots; f++) if (!used[f]) free.Add(f);
        clash = new bool[free.Count, free.Count];
        for (int i = 0; i < free.Count; i++) {
            clash[i, i] = true;
            foreach (int g in Conflicts(free[i])) { int j = free.IndexOf(g); if (j >= 0) clash[i, j] = true; }
        }
    }

    public IEnumerable<int> Conflicts(int id) {
        bool v = id >= slots;
        int s = id % slots, r = s / stride, c = s % stride;
        yield return v ? s : slots + s;
        if (!v) { if (c > 0) yield return id - 1; if (c < stride - 1) yield return id + 1; }
        else { if (r > 0) yield return id - stride; if (r < rows - 2) yield return id + stride; }
    }

    public void Close(byte[] open, int id) {
        bool v = id >= slots;
        int s = id % slots, p = s / stride * cols + s % stride;
        int along = v ? cols : 1, across = v ? 1 : cols;
        int fwd = v ? 8 : 2, back = v ? 4 : 1;
        open[p] &= (byte)~fwd; open[p + along] &= (byte)~fwd;
        open[p + across] &= (byte)~back; open[p + along + across] &= (byte)~back;
    }

    public byte[] Open(Layout l) {
        byte[] open = (byte[])rootOpen.Clone();
        foreach (int i in l.set) Close(open, free[i]);
        return open;
    }

    public int[] Distances(byte[] open, int player) {
        int[] d = new int[cells], q = new int[cells];
        for (int i = 0; i < cells; i++) d[i] = 999;
        int tail = 0, row = player == 0 ? 0 : rows - 1;
        for (int c = 0; c < cols; c++) { d[row * cols + c] = 0; q[tail++] = row * cols + c; }
        for (int head = 0; head < tail; head++) {
            int c = q[head];
            for (int k = 0; k < 4; k++) {
                if ((open[c] & (1 << k)) == 0) continue;
                int n = c + delta[k];
                if (d[n] != 999) continue;
                d[n] = d[c] + 1;
                q[tail++] = n;
            }
        }
        return d;
    }

    public bool Goal(int player, int cell) { return player == 0 ? cell < cols : cell >= cells - cols; }

    public int PawnMoves(byte[] open, int from, int other, int[] moves) {
        int count = 0;
        for (int d = 0; d < 4; d++) {
            int bit = 1 << d;
            if ((open[from] & bit) == 0) continue;
            int n = from + delta[d];
            if (n != other) moves[count++] = n;
            else if ((open[other] & bit) != 0) moves[count++] = other + delta[d];
            else {
                int across = d < 2 ? 2 : 0;
                if ((open[other] & (1 << across)) != 0) moves[count++] = other + delta[across];
                if ((open[other] & (2 << across)) != 0) moves[count++] = other + delta[across + 1];
            }
        }
        return count;
    }

    public int Lo(int k) { return Math.Max(0, k - b); }
    public int Hi(int k) { return Math.Min(a, k); }

    static ulong Key(int[] set) {
        ulong key = 0;
        foreach (int i in set) key = key << 8 | (byte)(i + 1);
        return key;
    }

    public void Build() {
        level = new List<Layout>[K + 1];
        level[0] = new List<Layout> { new Layout { set = new int[0] } };
        int n = free.Count;
        for (int k = 0; k < K; k++) {
            level[k + 1] = new List<Layout>();
            Dictionary<ulong, int> at = new Dictionary<ulong, int>();
            foreach (Layout l in level[k]) {
                l.child = new int[n];
                for (int f = 0; f < n; f++) {
                    l.child[f] = -1;
                    bool bad = false;
                    foreach (int i in l.set) if (clash[i, f]) { bad = true; break; }
                    if (bad) continue;
                    int[] set = new int[k + 1];
                    int w = 0; bool put = false;
                    foreach (int i in l.set) { if (!put && f < i) { set[w++] = f; put = true; } set[w++] = i; }
                    if (!put) set[w] = f;
                    ulong key = Key(set);
                    int index;
                    if (!at.TryGetValue(key, out index)) { index = level[k + 1].Count; at[key] = index; level[k + 1].Add(new Layout { set = set }); }
                    l.child[f] = index;
                }
            }
        }
    }

    public void Solve() {
        Build();
        for (int k = K; k >= 0; k--) {
            foreach (Layout l in level[k]) SolveLayout(k, l);
        }
    }

    // Scratch for one layout. A step to a neighbor is the same move whatever the other pawn does, so only the pairs
    // that stand next to each other need real move generation.
    int[] nb, deg, buf = new int[8];
    byte[] open;
    int[][] plain, goalStep;                 // by player: steps from a square that do not end the game; 1 if one does
    int[] winF, lossF, count, maxChild;
    bool[] drawF, hasMove;
    List<int>[] bucket;
    ulong[] cutUp, cutDown, cutLeft, cutRight;
    ulong rootUp, rootDown, rootLeft, rootRight, goal0, goal1;

    void Prepare() {
        int n = cells * cells * 2;
        nb = new int[cells * 4]; deg = new int[cells]; open = new byte[cells];
        plain = new int[][] { new int[cells], new int[cells] };
        goalStep = new int[][] { new int[cells], new int[cells] };
        winF = new int[n]; lossF = new int[n]; count = new int[n]; maxChild = new int[n];
        drawF = new bool[n]; hasMove = new bool[n];
        bucket = new List<int>[260];
        for (int i = 0; i < bucket.Length; i++) bucket[i] = new List<int>();
        for (int c = 0; c < cells; c++) {
            if ((rootOpen[c] & 1) != 0) rootUp |= 1UL << c;
            if ((rootOpen[c] & 2) != 0) rootDown |= 1UL << c;
            if ((rootOpen[c] & 4) != 0) rootLeft |= 1UL << c;
            if ((rootOpen[c] & 8) != 0) rootRight |= 1UL << c;
        }
        for (int c = 0; c < cols; c++) { goal0 |= 1UL << c; goal1 |= 1UL << (cells - 1 - c); }
        cutUp = new ulong[free.Count]; cutDown = new ulong[free.Count]; cutLeft = new ulong[free.Count]; cutRight = new ulong[free.Count];
        byte[] all = new byte[cells];
        for (int i = 0; i < free.Count; i++) {
            for (int c = 0; c < cells; c++) all[c] = 15;
            Close(all, free[i]);
            for (int c = 0; c < cells; c++) {
                if ((all[c] & 1) == 0) cutUp[i] |= 1UL << c;
                if ((all[c] & 2) == 0) cutDown[i] |= 1UL << c;
                if ((all[c] & 4) == 0) cutLeft[i] |= 1UL << c;
                if ((all[c] & 8) == 0) cutRight[i] |= 1UL << c;
            }
        }
    }

    ulong Flood(ulong reach, ulong up, ulong down, ulong left, ulong right) {
        while (true) {
            ulong next = reach | (reach & up) >> cols | (reach & down) << cols | (reach & left) >> 1 | (reach & right) << 1;
            if (next == reach) return reach;
            reach = next;
        }
    }

    void SolveLayout(int k, Layout l) {
        if (nb == null) Prepare();
        ulong up = rootUp, down = rootDown, left = rootLeft, right = rootRight;
        foreach (int i in l.set) { up &= ~cutUp[i]; down &= ~cutDown[i]; left &= ~cutLeft[i]; right &= ~cutRight[i]; }
        l.reach0 = Flood(goal0, up, down, left, right);
        l.reach1 = Flood(goal1, up, down, left, right);
        for (int c = 0; c < cells; c++) {
            int o = (int)((up >> c & 1) | (down >> c & 1) << 1 | (left >> c & 1) << 2 | (right >> c & 1) << 3);
            open[c] = (byte)o;
            int d = 0, p0 = 0, p1 = 0, g0 = 0, g1 = 0;
            for (int x = 0; x < 4; x++) {
                if ((o & (1 << x)) == 0) continue;
                int to = c + delta[x];
                nb[c * 4 + d++] = to;
                if (to < cols) g0 = 1; else p0++;
                if (to >= cells - cols) g1 = 1; else p1++;
            }
            deg[c] = d;
            plain[0][c] = p0; plain[1][c] = p1; goalStep[0][c] = g0; goalStep[1][c] = g1;
        }
        int size = cells * cells * 2, splits = Hi(k) - Lo(k) + 1, need = splits * size;
        // Big blocks: hundreds of thousands of small arrays would keep the garbage collector copying.
        if (block == null || used + need > block.Length) { block = new sbyte[Math.Max(need, 1 << 23)]; used = 0; }
        l.block = block; l.offset = used; used += need;
        for (int i = Lo(k); i <= Hi(k); i++) {
            int at = l.offset + (i - Lo(k)) * size;
            if (k == K || a - i <= 0 && b - (k - i) <= 0) SolveRace(l, block, at, up, down, left, right);
            else Array.Copy(SolveSplit(k, l, i), 0, block, at, size);
        }
    }

    sbyte[] block;
    int used;
    ulong[] wt0, wt1, done0, done1, lt0, lt1, nlt0, nlt1, valid0, valid1, jumps, moves0, moves1;

    // Cells that can step or jump into S while the other pawn stands on `other`.
    ulong Preds(ulong S, int other, ulong up, ulong down, ulong left, ulong right) {
        S &= ~(1UL << other);
        ulong me = ((S << cols) & up | (S >> cols) & down | (S << 1) & left | (S >> 1) & right) & ~(1UL << other);
        for (int x = 0; x < deg[other]; x++) if ((jumps[other * 4 + x] & S) != 0) me |= 1UL << nb[other * 4 + x];
        return me;
    }

    // A layout where nobody can place a fence: the pawn race, a whole row of squares at a time.
    // done0[p1] = White squares solved with White to move; done1[p0] = Black squares solved with Black to move.
    void SolveRace(Layout l, sbyte[] val, int at, ulong up, ulong down, ulong left, ulong right) {
        if (done0 == null) {
            done0 = new ulong[cells]; done1 = new ulong[cells]; wt0 = new ulong[cells]; wt1 = new ulong[cells];
            lt0 = new ulong[cells]; lt1 = new ulong[cells]; nlt0 = new ulong[cells]; nlt1 = new ulong[cells];
            valid0 = new ulong[cells]; valid1 = new ulong[cells]; jumps = new ulong[cells * 4];
            moves0 = new ulong[cells]; moves1 = new ulong[cells];
        }
        for (int other = 0; other < cells; other++) {
            for (int x = 0; x < deg[other]; x++) {
                int me = nb[other * 4 + x], d = 0;
                while (me + delta[d] != other || (open[me] & (1 << d)) == 0) d++;
                ulong mask = 0;
                if ((open[other] & (1 << d)) != 0) mask = 1UL << (other + delta[d]);
                else {
                    int across = d < 2 ? 2 : 0;
                    if ((open[other] & (1 << across)) != 0) mask |= 1UL << (other + delta[across]);
                    if ((open[other] & (2 << across)) != 0) mask |= 1UL << (other + delta[across + 1]);
                }
                jumps[other * 4 + x] = mask;
            }
        }
        int size = cells * cells * 2;
        ulong all = cells == 64 ? ~0UL : (1UL << cells) - 1;
        ulong stand0 = l.reach0 & ~goal0, stand1 = l.reach1 & ~goal1;
        for (int c = 0; c < cells; c++) {
            valid0[c] = (stand1 >> c & 1) != 0 ? stand0 & ~(1UL << c) : 0;    // c is Black's square
            valid1[c] = (stand0 >> c & 1) != 0 ? stand1 & ~(1UL << c) : 0;    // c is White's square
            wt0[c] = wt1[c] = lt0[c] = lt1[c] = 0;
        }
        for (int i = at; i < at + size; i++) val[i] = NONE;
        for (int c = 0; c < cells; c++) {
            for (ulong m = valid0[c]; m != 0; m &= m - 1) val[at + (Low(m) * cells + c) * 2] = 0;
            for (ulong m = valid1[c]; m != 0; m &= m - 1) val[at + (c * cells + Low(m)) * 2 + 1] = 0;
        }
        // Ply 1: a move onto the goal.
        for (int c = 0; c < cells; c++) {
            moves0[c] = Preds(all, c, up, down, left, right);
            moves1[c] = moves0[c];
            ulong win0 = Preds(goal0, c, up, down, left, right) & valid0[c];
            ulong win1 = Preds(goal1, c, up, down, left, right) & valid1[c];
            done0[c] = win0; done1[c] = win1;
            for (ulong m = win0; m != 0; m &= m - 1) { int p = Low(m); val[at + (p * cells + c) * 2] = 1; wt0[p] |= 1UL << c; }
            for (ulong m = win1; m != 0; m &= m - 1) { int p = Low(m); val[at + (c * cells + p) * 2 + 1] = 1; wt1[p] |= 1UL << c; }
        }
        // wt0[p0] = Black squares where White to move wins; wt1[p1] = White squares where Black to move wins.
        for (int ply = 2, quiet = 0; quiet < 2; ply += 2) {
            if (ply > 124) throw new Exception("distance over 125");
            bool changed = false;
            // Even ply: every move runs into a position the other side has already won.
            for (int c = 0; c < cells; c++) { nlt0[c] = 0; nlt1[c] = 0; }
            for (int c = 0; c < cells; c++) {
                ulong open0 = valid0[c] & ~done0[c], open1 = valid1[c] & ~done1[c];
                if (open0 != 0) {
                    // White moves with Black on c; the child is (p, c) with Black to move, won when p is in wt1[c].
                    ulong lose = open0 & moves0[c] & ~Preds(all & ~wt1[c], c, up, down, left, right);
                    done0[c] |= lose;
                    for (ulong m = lose; m != 0; m &= m - 1) { int p = Low(m); val[at + (p * cells + c) * 2] = (sbyte)-ply; nlt0[p] |= 1UL << c; changed = true; }
                }
                if (open1 != 0) {
                    ulong lose = open1 & moves1[c] & ~Preds(all & ~wt0[c], c, up, down, left, right);
                    done1[c] |= lose;
                    for (ulong m = lose; m != 0; m &= m - 1) { int p = Low(m); val[at + (c * cells + p) * 2 + 1] = (sbyte)-ply; nlt1[p] |= 1UL << c; changed = true; }
                }
            }
            quiet = changed ? 0 : quiet + 1;
            if (quiet >= 2) break;
            // Odd ply: a move into a position the other side has just lost.
            // nlt0[p0] = Black squares where White to move newly loses; nlt1[p1] = White squares where Black newly loses.
            changed = false;
            for (int c = 0; c < cells; c++) {
                if (nlt1[c] != 0) {
                    ulong win = Preds(nlt1[c], c, up, down, left, right) & valid0[c] & ~done0[c];
                    done0[c] |= win;
                    for (ulong m = win; m != 0; m &= m - 1) { int p = Low(m); val[at + (p * cells + c) * 2] = (sbyte)(ply + 1); lt0[p] |= 1UL << c; changed = true; }
                }
                if (nlt0[c] != 0) {
                    ulong win = Preds(nlt0[c], c, up, down, left, right) & valid1[c] & ~done1[c];
                    done1[c] |= win;
                    for (ulong m = win; m != 0; m &= m - 1) { int p = Low(m); val[at + (c * cells + p) * 2 + 1] = (sbyte)(ply + 1); lt1[p] |= 1UL << c; changed = true; }
                }
            }
            for (int c = 0; c < cells; c++) { wt0[c] |= lt0[c]; wt1[c] |= lt1[c]; lt0[c] = 0; lt1[c] = 0; }
            quiet = changed ? 0 : quiet + 1;
        }
    }

    sbyte[] SolveSplit(int k, Layout l, int used0) {
        int n = cells * cells * 2;
        int[] left = { a - used0, b - (k - used0) };
        sbyte[] val = new sbyte[n];
        bool fences = left[0] > 0 && k < K || left[1] > 0 && k < K;
        for (int p0 = 0; p0 < cells; p0++) {
            bool bad0 = p0 < cols || (l.reach0 >> p0 & 1) == 0;
            for (int p1 = 0; p1 < cells; p1++) {
                int i = (p0 * cells + p1) * 2;
                if (bad0 || p0 == p1 || p1 >= cells - cols || (l.reach1 >> p1 & 1) == 0) { val[i] = NONE; val[i + 1] = NONE; }
                winF[i] = winF[i + 1] = 999; lossF[i] = lossF[i + 1] = 0;
                drawF[i] = drawF[i + 1] = false; hasMove[i] = hasMove[i + 1] = false;
            }
        }
        for (int side = 0; fences && side < 2; side++) {
            if (left[side] <= 0) continue;
            for (int f = 0; f < free.Count; f++) {
                if (l.child[f] < 0) continue;
                Layout c = level[k + 1][l.child[f]];
                sbyte[] next = c.block;
                int from = c.offset + (used0 + (side == 0 ? 1 : 0) - Lo(k + 1)) * n;
                for (ulong m0 = c.reach0; m0 != 0; m0 &= m0 - 1) {
                    int p0 = Low(m0);
                    for (ulong m1 = c.reach1; m1 != 0; m1 &= m1 - 1) {
                        int p1 = Low(m1);
                        int i = (p0 * cells + p1) * 2 + side;
                        if (val[i] == NONE) continue;
                        int v = next[from + (i ^ 1)];
                        if (v == NONE) continue;
                        hasMove[i] = true;
                        if (v < 0) { if (1 - v < winF[i]) winF[i] = 1 - v; }
                        else if (v > 0) { if (v + 1 > lossF[i]) lossF[i] = v + 1; }
                        else drawF[i] = true;
                    }
                }
            }
        }
        // Pawn moves: a plain count for pawns apart, the real moves for pawns side by side.
        for (int me = 0; me < cells; me++) {
            for (int t = 0; t < 2; t++) {
                int steps = plain[t][me], wins = goalStep[t][me];
                for (int other = 0; other < cells; other++) {
                    int i = t == 0 ? (me * cells + other) * 2 : (other * cells + me) * 2 + 1;
                    count[i] = steps; maxChild[i] = 0;
                    if (wins == 1) winF[i] = 1;
                }
            }
            for (int x = 0; x < deg[me]; x++) {
                int other = nb[me * 4 + x];
                int moves = PawnMoves(open, me, other, buf);
                for (int t = 0; t < 2; t++) {
                    int i = t == 0 ? (me * cells + other) * 2 : (other * cells + me) * 2 + 1;
                    if (val[i] == NONE) continue;
                    if (winF[i] == 1) winF[i] = 999;       // the goal step may be the one the other pawn stands on
                    int c = 0;
                    for (int m = 0; m < moves; m++) {
                        if (Goal(t, buf[m])) winF[i] = 1;
                        else c++;
                    }
                    count[i] = c;
                    if (moves > 0) hasMove[i] = true;
                }
            }
        }
        // A fence win in 1 cannot exist (a fence never ends the game), so the reset above loses nothing.
        int top = 1;
        for (int i = 0; i < n; i++) {
            if (val[i] == NONE) continue;
            if (count[i] > 0 || winF[i] == 1) hasMove[i] = true;
            if (winF[i] != 999) { bucket[winF[i]].Add(i); if (winF[i] > top) top = winF[i]; }
            else if (count[i] == 0 && hasMove[i] && !drawF[i]) { bucket[lossF[i]].Add(i); if (lossF[i] > top) top = lossF[i]; }
        }
        for (int ply = 1; ply <= top; ply++) {
            List<int> now = bucket[ply];
            bool win = (ply & 1) == 1;
            for (int q = 0; q < now.Count; q++) {
                int i = now[q];
                if (val[i] != 0) continue;
                if (ply > 125) throw new Exception("distance over 125");
                val[i] = (sbyte)(win ? ply : -ply);
                int t = i & 1, pair = i >> 1, p0 = pair / cells, p1 = pair - p0 * cells;
                int s = 1 - t;                       // who moved into this position
                int moved = s == 0 ? p0 : p1, still = s == 0 ? p1 : p0;
                bool beside = false;
                for (int x = 0; x < deg[moved]; x++) {
                    int me = nb[moved * 4 + x];
                    if (me == still) continue;
                    top = Link(val, s == 0 ? (me * cells + p1) * 2 : (p0 * cells + me) * 2 + 1, win, ply, top);
                }
                for (int x = 0; x < deg[still]; x++) if (nb[still * 4 + x] == moved) beside = true;
                if (!beside) continue;
                // Jumps over the other pawn that land here.
                for (int x = 0; x < deg[still]; x++) {
                    int me = nb[still * 4 + x];
                    if (me == moved) continue;
                    int moves = PawnMoves(open, me, still, buf);
                    for (int m = 0; m < moves; m++) {
                        if (buf[m] != moved) continue;
                        top = Link(val, s == 0 ? (me * cells + p1) * 2 : (p0 * cells + me) * 2 + 1, win, ply, top);
                        break;
                    }
                }
            }
            now.Clear();
        }
        return val;
    }

    // Position j has a pawn move into a position just solved at this ply.
    int Link(sbyte[] val, int j, bool childWins, int ply, int top) {
        if (val[j] != 0) return top;
        int at = ply + 1;
        if (!childWins) bucket[at].Add(j);
        else {
            count[j]--;
            if (at > maxChild[j]) maxChild[j] = at;
            if (count[j] != 0 || winF[j] != 999 || drawF[j]) return top;
            at = Math.Max(maxChild[j], lossF[j]);
            bucket[at].Add(j);
        }
        return at > top ? at : top;
    }

    static readonly int[] Debruijn = {
        0, 1, 48, 2, 57, 49, 28, 3, 61, 58, 50, 42, 38, 29, 17, 4, 62, 55, 59, 36, 53, 51, 43, 22, 45, 39, 33, 30, 24, 18, 12, 5,
        63, 47, 56, 27, 60, 41, 37, 16, 54, 35, 52, 21, 44, 32, 23, 11, 46, 26, 40, 15, 34, 20, 31, 10, 25, 14, 19, 9, 13, 8, 7, 6 };
    static int Low(ulong v) { return Debruijn[((v & (~v + 1)) * 0x03f79d71b4cb0a89UL) >> 58]; }
}

struct Pos {
    public int k, l, used0, p0, p1, t;
}

class Mv {
    public int code;             // pawn: cell; fence: cells + id
    public bool fence;
    public Pos next;
    public bool over;            // the move reaches the goal
    public int sign, plies;      // for the side that moves: 1 win, -1 loss, 0 draw
}

class Finder {
    Frame f;
    public Finder(Frame f) { this.f = f; }

    public int Value(Pos s) {
        Frame.Layout l = f.level[s.k][s.l];
        return l.block[l.offset + (s.used0 - f.Lo(s.k)) * f.cells * f.cells * 2 + (s.p0 * f.cells + s.p1) * 2 + s.t];
    }

    public int[] Dist(Pos s, int player) { return f.Distances(f.Open(f.level[s.k][s.l]), player); }
    public int D(Pos s, int player) { return Dist(s, player)[player == 0 ? s.p0 : s.p1]; }
    public int Left(Pos s, int side) { return side == 0 ? f.a - s.used0 : f.b - (s.k - s.used0); }

    public List<Mv> Moves(Pos s) {
        List<Mv> list = new List<Mv>();
        Frame.Layout l = f.level[s.k][s.l];
        int me = s.t == 0 ? s.p0 : s.p1, other = s.t == 0 ? s.p1 : s.p0;
        int[] buf = new int[8];
        int n = f.PawnMoves(f.Open(l), me, other, buf);
        for (int i = 0; i < n; i++) {
            Mv m = new Mv { code = buf[i], next = s };
            if (s.t == 0) m.next.p0 = buf[i]; else m.next.p1 = buf[i];
            m.next.t = 1 - s.t;
            if (f.Goal(s.t, buf[i])) { m.over = true; m.sign = 1; m.plies = 1; }
            else {
                int v = Value(m.next);
                m.sign = v < 0 ? 1 : v > 0 ? -1 : 0;
                m.plies = Math.Abs(v) + 1;
            }
            list.Add(m);
        }
        if (Left(s, s.t) > 0) {
            for (int x = 0; x < f.free.Count; x++) {
                int c = l.child[x];
                if (c < 0) continue;
                Frame.Layout cl = f.level[s.k + 1][c];
                if ((cl.reach0 >> s.p0 & 1) == 0 || (cl.reach1 >> s.p1 & 1) == 0) continue;
                Mv m = new Mv { code = f.cells + f.free[x], fence = true, next = s };
                m.next.k = s.k + 1; m.next.l = c; m.next.used0 = s.used0 + (s.t == 0 ? 1 : 0); m.next.t = 1 - s.t;
                int v = Value(m.next);
                m.sign = v < 0 ? 1 : v > 0 ? -1 : 0;
                m.plies = Math.Abs(v) + 1;
                list.Add(m);
            }
        }
        return list;
    }

    // The best-line.js defense in a lost position.
    public Mv BestDefence(Pos s, List<Mv> all) {
        int me = s.t, other = 1 - me;
        int here = D(s, me);
        List<Mv> pool = all.FindAll(m => m.sign == -1);
        List<Mv> onward = pool.FindAll(m => D(m.next, me) <= here);
        if (onward.Count > 0) pool = onward;
        int longest = 0;
        foreach (Mv m in pool) longest = Math.Max(longest, m.plies);
        List<Mv> tied = pool.FindAll(m => m.plies == longest);
        if (tied.Count == 1) return tied[0];
        int most = -9999;
        int[] margin = new int[tied.Count];
        for (int i = 0; i < tied.Count; i++) { margin[i] = D(tied[i].next, other) - D(tied[i].next, me); most = Math.Max(most, margin[i]); }
        Mv best = null;
        int[] score = null;
        for (int i = 0; i < tied.Count; i++) {
            if (margin[i] != most) continue;
            Mv m = tied[i];
            List<Mv> wins = Moves(m.next).FindAll(r => r.sign == 1);
            int fastest = wins.FindAll(r => r.plies == longest - 1).Count;
            int[] rank = { margin[i], -fastest, -wins.Count, m.fence ? 0 : 1 };
            int at = -1;
            if (score != null) for (int j = 0; j < 4; j++) if (rank[j] != score[j]) { at = j; break; }
            if (best == null || (at >= 0 && rank[at] > score[at])) { best = m; score = rank; }
        }
        return best;
    }

    // A move a player is drawn to: a step closer to the goal, or a fence that costs them more than it costs you.
    int Lure(Pos s, Mv m, int mine, int theirs) {
        if (!m.fence) return mine - D(m.next, s.t) > 0 ? 2 + mine - D(m.next, s.t) : 0;
        int gain = D(m.next, 1 - s.t) - theirs, cost = D(m.next, s.t) - mine;
        return gain - cost > 0 ? 1 + gain - cost : 0;
    }

    public class Found {
        public Pos start;
        public List<int> line = new List<int>();
        public int counted, losing, plies, fences, trapMove = -1, trapReply = -1;
        public string sig;
        public double score;
    }

    // d0, d1: distances at the root, shared by every placement.
    public Found Try(Pos s, int[] d0, int[] d1) {
        int me = s.t, them = 1 - me;
        int v = Value(s);
        if (v == Frame.NONE || v < 5) return null;
        int mine = me == 0 ? d0[s.p0] : d1[s.p1], theirs = me == 0 ? d1[s.p1] : d0[s.p0];
        if (mine < 2 || theirs < 2) return null;
        List<Mv> first = Moves(s);
        Mv key = null;
        foreach (Mv m in first) if (m.sign == 1) { if (key != null) return null; key = m; }
        if (key == null || key.over) return null;

        Found r = new Found { start = s, plies = v, losing = first.Count - 1 };
        StringBuilder kinds = new StringBuilder();
        List<string> turnKinds = new List<string>();
        Pos at = s;
        List<Mv> all = first;
        bool backStep = false, theirJump = false, ownJump = false, theirFence = false, seal = false, quiet = false, selfCost = false;
        for (int turn = 0; turn < 14; turn++) {
            Mv win = null;
            int wins = 0;
            foreach (Mv m in all) if (m.sign == 1) { win = m; wins++; }
            if (wins != 1) break;
            string kind;
            bool thought;
            int before = D(at, me), after = D(win.next, me);
            if (win.fence) {
                thought = true;
                int gain = D(win.next, them) - D(at, them);
                int cost = after - before;
                kind = gain >= 3 ? "S" : gain > 0 ? "W" : "Q";
                if (cost > 0) kind += "c";
            } else {
                thought = !win.over && after >= before;
                int from = me == 0 ? at.p0 : at.p1;
                bool jump = Math.Abs(win.code / f.cols - from / f.cols) + Math.Abs(win.code % f.cols - from % f.cols) != 1;
                kind = jump ? "J" : after > before ? "B" : after == before ? "A" : "F";
            }
            turnKinds.Add(kind);
            if (thought) r.counted = turn + 1;
            r.line.Add(win.code);
            at = win.next;
            if (win.over) break;
            List<Mv> replies = Moves(at);
            Mv reply = BestDefence(at, replies);
            r.line.Add(reply.code);
            if (reply.fence) kinds.Append('f');
            else {
                int from = them == 0 ? at.p0 : at.p1;
                bool jump = Math.Abs(reply.code / f.cols - from / f.cols) + Math.Abs(reply.code % f.cols - from % f.cols) != 1;
                kinds.Append(jump && D(reply.next, them) >= D(at, them) ? 'j' : '.');
            }
            at = reply.next;
            all = Moves(at);
        }
        if (r.counted < 2) return null;

        // The tempting wrong move that only a fence punishes.
        int bestLure = 0;
        foreach (Mv m in first) {
            if (m.sign != -1) continue;
            int lure = Lure(s, m, mine, theirs);
            if (lure <= bestLure) continue;
            List<Mv> replies = Moves(m.next);
            Mv fence = null;
            bool pawnWins = false;
            foreach (Mv x in replies) if (x.sign == 1) { if (!x.fence) { pawnWins = true; break; } if (fence == null || x.plies < fence.plies) fence = x; }
            if (pawnWins || fence == null) continue;
            bestLure = lure; r.trapMove = m.code; r.trapReply = fence.code;
        }
        if (r.trapMove < 0) return null;

        string asked = "";
        for (int i = 0; i < r.counted; i++) {
            asked += turnKinds[i];
            if (i < r.counted - 1) asked += kinds[i];
            if (turnKinds[i][0] == 'B') backStep = true;
            if (turnKinds[i][0] == 'J') ownJump = true;
            if (turnKinds[i][0] == 'S') seal = true;
            if (turnKinds[i][0] == 'Q') quiet = true;
            if (turnKinds[i].EndsWith("c")) selfCost = true;
            if ("SWQ".IndexOf(turnKinds[i][0]) >= 0) r.fences++;
        }
        for (int i = 0; i < kinds.Length; i++) { if (kinds[i] == 'f') theirFence = true; if (kinds[i] == 'j') theirJump = true; }
        r.sig = asked + "|" + (theirJump ? "j" : "");

        // How much a first guess misses it: the key move itself is no lure.
        int keyLure = Lure(s, key, mine, theirs);
        int maxLure = 0;
        foreach (Mv m in first) maxLure = Math.Max(maxLure, Lure(s, m, mine, theirs));
        double score = 2.0 * Math.Min(r.counted, 6) + Math.Min(r.losing, 60) / 15.0 + Math.Min(v, 30) / 8.0;
        score += keyLure == 0 ? 4 : keyLure < maxLure ? 2 : 0;
        if (backStep) score += 3;
        if (theirJump) score += 3;
        if (backStep && theirJump) score += 4;
        if (ownJump) score += 1;
        if (quiet) score += 2;
        if (selfCost) score += 1.5;
        if (seal) score += 1;
        if (theirFence) score += 1.5;
        r.score = score;
        return r;
    }
}

class Program {
    static void Main() {
        try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal; } catch (Exception) { }
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
        System.Threading.Thread.CurrentThread.CurrentCulture = CultureInfo.InvariantCulture;
        string line;
        while ((line = Console.ReadLine()) != null) {
            string[] p = line.Split(' ');
            if (p.Length < 5) continue;
            Stopwatch watch = Stopwatch.StartNew();
            List<int> placed = new List<int>();
            if (p.Length > 5 && p[5].Length > 0) foreach (string x in p[5].Split(',')) placed.Add(int.Parse(x));
            Frame f = new Frame(int.Parse(p[1]), int.Parse(p[2]), int.Parse(p[3]), int.Parse(p[4]), placed);
            try {
                f.Solve();
            } catch (Exception e) {
                Console.Error.WriteLine(p[0] + " " + p[3] + "-" + p[4] + ": " + e.Message);
                continue;
            }
            Finder finder = new Finder(f);
            int[] d0 = f.Distances(f.rootOpen, 0), d1 = f.Distances(f.rootOpen, 1);
            // The two best placements of each line shape.
            Dictionary<string, List<Finder.Found>> shapes = new Dictionary<string, List<Finder.Found>>();
            int hits = 0;
            double solveMs = watch.Elapsed.TotalMilliseconds;
            for (int p0 = f.cols; p0 < f.cells; p0++) for (int p1 = 0; p1 < f.cells - f.cols; p1++) for (int t = 0; t < 2; t++) {
                if (p0 == p1) continue;
                if (watch.Elapsed.TotalMilliseconds - solveMs > 60000) break;
                Pos s = new Pos { k = 0, l = 0, used0 = 0, p0 = p0, p1 = p1, t = t };
                Finder.Found r = finder.Try(s, d0, d1);
                if (r == null) continue;
                hits++;
                List<Finder.Found> list;
                if (!shapes.TryGetValue(r.sig, out list)) shapes[r.sig] = list = new List<Finder.Found>();
                list.Add(r);
                list.Sort((x, y) => y.score.CompareTo(x.score));
                if (list.Count > 2) list.RemoveAt(2);
            }
            List<Finder.Found> keep = new List<Finder.Found>();
            foreach (List<Finder.Found> list in shapes.Values) keep.AddRange(list);
            keep.Sort((x, y) => y.score.CompareTo(x.score));
            for (int i = 0; i < keep.Count && i < 24; i++) {
                Finder.Found r = keep[i];
                Console.WriteLine("{{\"frame\":\"{0}\",\"rows\":{1},\"cols\":{2},\"left\":[{3},{4}],\"fences\":[{5}],\"p0\":{6},\"p1\":{7},\"t\":{8},\"line\":[{9}],\"counted\":{10},\"losing\":{11},\"plies\":{12},\"trap\":[{13},{14}],\"sig\":\"{15}\",\"score\":{16}}}",
                    p[0], f.rows, f.cols, f.a, f.b, p.Length > 5 ? p[5] : "", r.start.p0, r.start.p1, r.start.t, string.Join(",", r.line), r.counted, r.losing, r.plies, r.trapMove, r.trapReply, r.sig, Math.Round(r.score, 2));
            }
            Console.Out.Flush();
            Console.Error.WriteLine("{0} {1}x{2} {3}-{4} free {5} layouts {6} solve {7:0}ms total {8:0}ms hits {9} shapes {10}",
                p[0], f.rows, f.cols, f.a, f.b, f.free.Count, f.level[f.K].Count, solveMs, watch.Elapsed.TotalMilliseconds, hits, shapes.Count);
        }
    }
}
