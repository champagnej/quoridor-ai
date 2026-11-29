"""Train the learned evaluation on self-play records (harness/selfplay.js) and export weights for src/js/neteval.js.

    python harness/train.py --data train/gen1.bin --out train/gen1.json --h1 128 --h2 32 --epochs 6

Each record is RAW_LEN bytes of neteval.encode plus the search estimate q and the outcome z, both for the
side to move. The target is 0.5*z + 0.5*q: the outcome is the truth but noisy, the search estimate is smooth.
Positions are mirrored left-right at random (the rules are symmetric that way). The last 5% of the file is
held out for validation (records are written game by game, so this is mostly unseen games).
"""
import argparse, json, math, time
import numpy as np
import torch
import torch.nn as nn

RAW, REC = 294, 296
NET_IN = 474  # see neteval.js: 454 board inputs + 3 race scalars + 17 race one-hot

# Left-right mirror: cell (r, c) -> (r, 8 - c); wall slot (r, c) -> (r, 7 - c).
MIR_CELL = np.array([r * 9 + (8 - c) for r in range(9) for c in range(9)])
MIR_SLOT = np.array([r * 8 + (7 - c) for r in range(8) for c in range(8)])
PERM = np.arange(RAW)
PERM[4:68] = 4 + MIR_SLOT
PERM[68:132] = 68 + MIR_SLOT
PERM[132:213] = 132 + MIR_CELL
PERM[213:294] = 213 + MIR_CELL


def load(path):
    b = np.fromfile(path, dtype=np.uint8)
    b = b[: len(b) // REC * REC].reshape(-1, REC)
    return b[:, :RAW].copy(), b[:, RAW].astype(np.float32) / 255.0, b[:, RAW + 1].astype(np.float32)


def mirror(raw):
    out = raw[:, PERM].copy()
    out[:, 0] = MIR_CELL[raw[:, 0]]
    out[:, 1] = MIR_CELL[raw[:, 1]]
    return out


def expand(raw):  # raw: uint8 tensor (B, RAW) on device -> float (B, NET_IN), same as neteval.expand
    B = raw.shape[0]
    x = torch.zeros(B, NET_IN, device=raw.device)
    idx = torch.arange(B, device=raw.device)
    x[idx, raw[:, 0].long()] = 1
    x[idx, 81 + raw[:, 1].long()] = 1
    x[:, 162:290] = raw[:, 4:132].float()
    x[:, 290:371] = raw[:, 132:213].float() / 16
    x[:, 371:452] = raw[:, 213:294].float() / 16
    x[:, 452] = raw[:, 2].float() / 10
    x[:, 453] = raw[:, 3].float() / 10
    dm = raw[idx, 132 + raw[:, 0].long()].float()
    dop = raw[idx, 213 + raw[:, 1].long()].float()
    diff = dop - dm
    x[:, 454] = dm / 16
    x[:, 455] = dop / 16
    x[:, 456] = diff / 8
    x[idx, 457 + diff.clamp(-8, 8).long() + 8] = 1
    return x


class Net(nn.Module):
    def __init__(self, h1, h2):
        super().__init__()
        self.l1, self.l2, self.l3 = nn.Linear(NET_IN, h1), nn.Linear(h1, h2), nn.Linear(h2, 1)

    def forward(self, x):
        return self.l3(torch.relu(self.l2(torch.relu(self.l1(x))))).squeeze(-1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", nargs="+", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--h1", type=int, default=128)
    ap.add_argument("--h2", type=int, default=32)
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--batch", type=int, default=4096)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--zw", type=float, default=0.5, help="weight of the outcome in the target")
    a = ap.parse_args()

    parts = [load(p) for p in a.data]
    raw = np.concatenate([p[0] for p in parts]); q = np.concatenate([p[1] for p in parts]); z = np.concatenate([p[2] for p in parts])
    n = len(raw); nv = max(1000, n // 20)
    print(f"{n} positions, {nv} held out")
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    tr = [torch.from_numpy(x[:-nv]) for x in (raw, q, z)]
    va = [torch.from_numpy(x[-nv:]).to(dev) for x in (raw, q, z)]
    tr_mir = torch.from_numpy(mirror(raw[:-nv]))

    torch.manual_seed(0)
    net = Net(a.h1, a.h2).to(dev)
    opt = torch.optim.Adam(net.parameters(), lr=a.lr)
    steps = a.epochs * math.ceil(len(tr[0]) / a.batch)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=steps)
    bce = nn.BCEWithLogitsLoss()

    def evaluate():
        net.eval()
        with torch.no_grad():
            logits = torch.cat([net(expand(va[0][i:i + 16384])) for i in range(0, nv, 16384)])
            p = torch.sigmoid(logits)
            zl = bce(logits, va[2]).item()
            acc = ((p > 0.5).float() == va[2]).float().mean().item()
            qmae = (p - va[1]).abs().mean().item()
            # Baseline: the search estimate itself as a predictor of the outcome.
            qe = va[1].clamp(1e-4, 1 - 1e-4)
            qloss = -(va[2] * qe.log() + (1 - va[2]) * (1 - qe).log()).mean().item()
            qacc = ((va[1] > 0.5).float() == va[2]).float().mean().item()
        net.train()
        return zl, acc, qmae, qloss, qacc

    t0 = time.time()
    for ep in range(a.epochs):
        perm = torch.randperm(len(tr[0]))
        tot = 0.0
        for i in range(0, len(perm), a.batch):
            idx = perm[i:i + a.batch]
            flip = torch.rand(len(idx)) < 0.5
            rb = torch.where(flip[:, None], tr_mir[idx], tr[0][idx]).to(dev, non_blocking=True)
            tgt = (a.zw * tr[2][idx] + (1 - a.zw) * tr[1][idx]).to(dev)
            loss = bce(net(expand(rb)), tgt)
            opt.zero_grad(); loss.backward(); opt.step(); sched.step()
            tot += loss.item() * len(idx)
        zl, acc, qmae, qloss, qacc = evaluate()
        print(f"epoch {ep + 1}  train {tot / len(perm):.4f}  val outcome-loss {zl:.4f} acc {acc:.3f} |p-q| {qmae:.3f}"
              f"  (search q alone: loss {qloss:.4f} acc {qacc:.3f})  {time.time() - t0:.0f}s")

    sd = {k: v.detach().cpu().numpy() for k, v in net.state_dict().items()}
    w = {"h1": a.h1, "h2": a.h2,
         "W1": sd["l1.weight"].T.reshape(-1).tolist(), "b1": sd["l1.bias"].tolist(),
         "W2": sd["l2.weight"].T.reshape(-1).tolist(), "b2": sd["l2.bias"].tolist(),
         "W3": sd["l3.weight"].reshape(-1).tolist(), "b3": float(sd["l3.bias"][0])}
    # A few held-out positions with the PyTorch value, so the JS inference can be checked against it.
    net.eval()
    with torch.no_grad():
        pv = torch.sigmoid(net(expand(va[0][:8]))).cpu().tolist()
    w["check"] = [{"raw": va[0][k].cpu().tolist(), "p": pv[k]} for k in range(8)]
    w["meta"] = {"positions": n, "data": a.data, "epochs": a.epochs, "zw": a.zw, "val": evaluate()[:3]}
    with open(a.out, "w") as f:
        json.dump(w, f, separators=(",", ":"))
    print("wrote", a.out)


if __name__ == "__main__":
    main()
