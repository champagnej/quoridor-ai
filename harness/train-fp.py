"""Experiment (2026-12-01): does the evaluator learn better with extra inputs about fences?

Trains the same small net as harness/train.py on the same records, with optional extra inputs, and prints the
held-out outcome loss, so variants can be compared. Run from the repo root:

    python harness/train-fp.py --data A.bin B.bin --fp A.fp.bin B.fp.bin --feat fp --out train/x.json

--feat: base (today's 474 inputs) | wl (adds fences left one-hot, 11 per side) | fp (adds fence potential from
harness/fence-potential.js: best single fence and greedy 3 fences, per side) | both.
"""
import argparse, json, math, sys, time, os
import numpy as np
import torch
import torch.nn as nn

sys.path.insert(0, os.path.dirname(__file__))
import importlib.util
spec = importlib.util.spec_from_file_location("train", os.path.join(os.path.dirname(__file__), "train.py"))
T = importlib.util.module_from_spec(spec); spec.loader.exec_module(T)

EXTRA = {"base": 0, "wl": 22, "fp": 4 + 18, "both": 22 + 4 + 18}


def extra(raw, fp, feat):
    B = raw.shape[0]
    cols = []
    idx = torch.arange(B, device=raw.device)
    if feat in ("wl", "both"):
        for k in (2, 3):
            oh = torch.zeros(B, 11, device=raw.device); oh[idx, raw[:, k].long().clamp(0, 10)] = 1; cols.append(oh)
    if feat in ("fp", "both"):
        f = fp.float()
        cols.append(torch.stack([f[:, 0] / 8, f[:, 1] / 16, f[:, 2] / 8, f[:, 3] / 16], 1))
        # The fence race: what my fences could add minus what theirs could, against the step race.
        dm = raw[idx, 132 + raw[:, 0].long()].float(); dop = raw[idx, 213 + raw[:, 1].long()].float()
        net = (dop + f[:, 1]) - (dm + f[:, 3])
        oh = torch.zeros(B, 18, device=raw.device); oh[idx, net.clamp(-8, 9).long() + 8] = 1; cols.append(oh)
    return torch.cat(cols, 1) if cols else torch.zeros(B, 0, device=raw.device)


class Net(nn.Module):
    def __init__(self, nin, h1, h2):
        super().__init__()
        self.l1, self.l2, self.l3 = nn.Linear(nin, h1), nn.Linear(h1, h2), nn.Linear(h2, 1)

    def forward(self, x):
        return self.l3(torch.relu(self.l2(torch.relu(self.l1(x))))).squeeze(-1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", nargs="+", required=True)
    ap.add_argument("--fp", nargs="+", required=True)
    ap.add_argument("--feat", default="base", choices=list(EXTRA))
    ap.add_argument("--out", default=None)
    ap.add_argument("--init", help="start from an exported net with the same features")
    ap.add_argument("--no-mirror", action="store_true")
    ap.add_argument("--game-sizes", help="hold out whole games using the record counts from selfplay.js")
    ap.add_argument("--h1", type=int)
    ap.add_argument("--h2", type=int)
    ap.add_argument("--epochs", type=int, default=6)
    ap.add_argument("--batch", type=int, default=4096)
    ap.add_argument("--lr", type=float, default=2e-3)
    ap.add_argument("--zw", type=float, default=0.0)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()

    parts = [T.load(p) for p in a.data]
    fps = [np.fromfile(p, dtype=np.uint8).reshape(-1, 4) for p in a.fp]
    raw = np.concatenate([p[0] for p in parts]); q = np.concatenate([p[1] for p in parts]); z = np.concatenate([p[2] for p in parts])
    fp = np.concatenate(fps)
    assert len(fp) == len(raw), (len(fp), len(raw))
    n = len(raw)
    if a.game_sizes:
        with open(a.game_sizes) as f:
            sizes = [size for size in json.load(f) if size]
        if len(sizes) < 2 or any(size < 0 for size in sizes) or sum(sizes) != n:
            ap.error("need at least two recorded games and game sizes matching the data")
        nv = sum(sizes[-max(1, len(sizes) // 5):])
    else:
        nv = min(max(1000, n // 20), n - 1)
    if n < 2:
        ap.error("need at least two records")
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    tr = [torch.from_numpy(x[:-nv]) for x in (raw, q, z, fp)]
    va = [torch.from_numpy(x[-nv:]).to(dev) for x in (raw, q, z, fp)]
    # Fence potential is the same in the mirror image, but a map need not be.
    tr_mir = None if a.no_mirror else torch.from_numpy(T.mirror(raw[:-nv]))

    torch.manual_seed(a.seed)
    nin = T.NET_IN + EXTRA[a.feat]
    init = None
    if a.init:
        with open(a.init) as f:
            init = json.load(f)
        if init.get("feat", "base") != a.feat or init.get("nin", T.NET_IN) != nin:
            ap.error("initial net has different input features")
    a.h1 = a.h1 if a.h1 is not None else init["h1"] if init else 32
    a.h2 = a.h2 if a.h2 is not None else init["h2"] if init else 16
    net = Net(nin, a.h1, a.h2).to(dev)
    if init:
        if (a.h1, a.h2) != (init["h1"], init["h2"]):
            ap.error("initial net has different hidden layer sizes")
        with torch.no_grad():
            for i, layer in enumerate((net.l1, net.l2, net.l3), 1):
                weight = torch.tensor(init[f"W{i}"]).reshape(layer.in_features, layer.out_features)
                layer.weight.copy_(weight.T)
                layer.bias.copy_(torch.tensor(init[f"b{i}"]).reshape_as(layer.bias))
    opt = torch.optim.Adam(net.parameters(), lr=a.lr)
    steps = a.epochs * math.ceil(len(tr[0]) / a.batch)
    sched = None if init else torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=a.lr, total_steps=steps)
    bce = nn.BCEWithLogitsLoss()
    X = lambda r, f: torch.cat([T.expand(r), extra(r, f, a.feat)], 1)

    def evaluate():
        net.eval()
        with torch.no_grad():
            logits = torch.cat([net(X(va[0][i:i + 16384], va[3][i:i + 16384])) for i in range(0, nv, 16384)])
            p = torch.sigmoid(logits)
            zl = bce(logits, va[2]).item(); acc = ((p > 0.5).float() == va[2]).float().mean().item()
        net.train()
        return zl, acc

    t0 = time.monotonic()
    before = evaluate()[0] if init else None
    for ep in range(a.epochs):
        perm = torch.randperm(len(tr[0]))
        for i in range(0, len(perm), a.batch):
            idx = perm[i:i + a.batch]
            rb = tr[0][idx]
            if tr_mir is not None:
                flip = torch.rand(len(idx)) < 0.5
                rb = torch.where(flip[:, None], tr_mir[idx], rb)
            rb = rb.to(dev)
            fb = tr[3][idx].to(dev)
            tgt = (a.zw * tr[2][idx] + (1 - a.zw) * tr[1][idx]).to(dev)
            loss = bce(net(X(rb, fb)), tgt)
            opt.zero_grad(); loss.backward(); opt.step()
            if sched is not None:
                sched.step()
    zl, acc = evaluate()
    elapsed = time.monotonic() - t0
    if before is not None:
        print(f"{nv} held-out records  outcome-loss {before:.4f} -> {zl:.4f}")
    print(f"feat={a.feat} zw={a.zw} h={a.h1}/{a.h2} seed={a.seed}  val outcome-loss {zl:.4f}  acc {acc:.3f}  {elapsed:.2f}s")
    if a.out:
        sd = {k: v.detach().cpu().numpy() for k, v in net.state_dict().items()}
        w = {"h1": a.h1, "h2": a.h2, "feat": a.feat, "nin": nin,
             "W1": sd["l1.weight"].T.reshape(-1).tolist(), "b1": sd["l1.bias"].tolist(),
             "W2": sd["l2.weight"].T.reshape(-1).tolist(), "b2": sd["l2.bias"].tolist(),
             "W3": sd["l3.weight"].reshape(-1).tolist(), "b3": float(sd["l3.bias"][0])}
        net.eval()
        with torch.no_grad():
            pv = torch.sigmoid(net(X(va[0][:8], va[3][:8]))).cpu().tolist()
        w["check"] = [{"raw": va[0][k].cpu().tolist(), "p": p} for k, p in enumerate(pv)]
        w["meta"] = {"data": a.data, "feat": a.feat, "zw": a.zw, "val": [zl, acc]}
        if before is not None:
            w["meta"].update(init=a.init, val_before=before, seconds=elapsed, held_out=nv)
        with open(a.out, "w") as f:
            json.dump(w, f, separators=(",", ":"))


if __name__ == "__main__":
    main()
