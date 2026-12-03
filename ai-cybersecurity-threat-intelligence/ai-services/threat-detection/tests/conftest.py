import sys
from pathlib import Path

import pytest

DATASETS = Path(__file__).resolve().parents[3] / "datasets"
if str(DATASETS) not in sys.path:
    sys.path.insert(0, str(DATASETS))

from generate import dataset_hash, generate  # noqa: E402


@pytest.fixture(scope="session")
def dataset():
    events, labels = generate(seed=42, days=14)
    return events, labels, dataset_hash(events)
