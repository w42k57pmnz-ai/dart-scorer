"""Wandelt das beste Modell für die App um:  python export_onnx.py board|tips"""
import sys

import numpy as np
import torch

from darts import limits
from darts.dataset import CHANNELS, SIZES
from darts.model import PointNet


def main(task):
    state = torch.load(limits.RUNS / task / "best.pt", map_location="cpu")
    model = PointNet(CHANNELS[task])
    model.load_state_dict(state["model"])
    model.eval()
    path = limits.RUNS / task / f"{task}.onnx"
    example = torch.rand(1, 3, state["size"], state["size"]) - 0.5
    options = {"input_names": ["image"], "output_names": ["logits"], "opset_version": 16}
    try:
        torch.onnx.export(model, example, str(path), dynamo=False, **options)
    except TypeError:  # ältere PyTorch-Versionen kennen "dynamo" nicht
        torch.onnx.export(model, example, str(path), **options)

    import onnxruntime

    session = onnxruntime.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    with torch.no_grad():
        difference = np.abs(session.run(None, {"image": example.numpy()})[0] - model(example).numpy()).max()
    print(f"{path}: {path.stat().st_size / 1e6:.1f} MB, größte Abweichung zum Original {difference:.1e}")


if __name__ == "__main__":
    if len(sys.argv) != 2 or sys.argv[1] not in SIZES:
        raise SystemExit(__doc__)
    main(sys.argv[1])
