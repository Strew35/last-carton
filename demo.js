window.demo = {
  "states": {
    "?-?": {
      "verdict": "HOLD",
      "delivered": [
        44,
        48
      ],
      "remaining": [
        0,
        4
      ],
      "worlds": 4,
      "next": "A"
    },
    "?-10": {
      "verdict": "HOLD",
      "delivered": [
        44,
        48
      ],
      "remaining": [
        0,
        4
      ],
      "worlds": 2,
      "next": "A"
    },
    "?-12": {
      "verdict": "HOLD",
      "delivered": [
        44,
        48
      ],
      "remaining": [
        0,
        4
      ],
      "worlds": 2,
      "next": "A"
    },
    "10-?": {
      "verdict": "OPEN",
      "delivered": [
        44
      ],
      "remaining": [
        4
      ],
      "worlds": 2,
      "next": null
    },
    "10-10": {
      "verdict": "OPEN",
      "delivered": [
        44
      ],
      "remaining": [
        4
      ],
      "worlds": 1,
      "next": null
    },
    "10-12": {
      "verdict": "OPEN",
      "delivered": [
        44
      ],
      "remaining": [
        4
      ],
      "worlds": 1,
      "next": null
    },
    "12-?": {
      "verdict": "FILLED",
      "delivered": [
        48
      ],
      "remaining": [
        0
      ],
      "worlds": 2,
      "next": null
    },
    "12-10": {
      "verdict": "FILLED",
      "delivered": [
        48
      ],
      "remaining": [
        0
      ],
      "worlds": 1,
      "next": null
    },
    "12-12": {
      "verdict": "FILLED",
      "delivered": [
        48
      ],
      "remaining": [
        0
      ],
      "worlds": 1,
      "next": null
    }
  },
  "rules": [
    {
      "id": "batch",
      "title": "Check the feed",
      "href": "proof/batch.receipt.json"
    },
    {
      "id": "label",
      "title": "Bind the historical label",
      "href": "proof/label.receipt.json"
    },
    {
      "id": "undo",
      "title": "Reverse the original pick",
      "href": "proof/undo.receipt.json"
    },
    {
      "id": "close",
      "title": "Decide and request a scan",
      "href": "proof/close.receipt.json"
    },
    {
      "id": "split",
      "title": "Synthetic events / SO-48/01",
      "href": "proof/split.receipt.json"
    }
  ],
  "pin": {
    "sha256": "f7db31c69a34d03928169931a1bb693c1455efbbc41336e111cb4a7f3320fb8e",
    "stateRoot": "sha256-55270e3bd044f476ddf487ec3361d0a0aab1df7cbf02e0020d9e294d68e02335"
  }
};
