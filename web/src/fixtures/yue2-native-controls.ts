// Synthetic Controller preparation descriptor; no installed readiness claim.
export default {
  "contract": "yue2-native-controls-v1",
  "status": "source-only",
  "submittable": false,
  "groups": [
    "request",
    "composition",
    "semantic",
    "acoustic"
  ],
  "controls": [
    {
      "path": [
        "style"
      ],
      "group": "request",
      "required": true,
      "schema": {
        "maxLength": 1024,
        "minLength": 1,
        "type": "string"
      },
      "max_bytes": 4096,
      "multiline": true
    },
    {
      "path": [
        "lyrics"
      ],
      "group": "request",
      "required": false,
      "schema": {
        "default": "",
        "maxLength": 4096,
        "type": "string"
      },
      "max_bytes": 16384,
      "multiline": true
    },
    {
      "path": [
        "score_source"
      ],
      "group": "request",
      "required": false,
      "schema": {
        "default": "generate",
        "enum": [
          "generate",
          "provided",
          "off"
        ],
        "type": "string"
      }
    },
    {
      "path": [
        "mode"
      ],
      "group": "request",
      "required": false,
      "schema": {
        "default": "full",
        "enum": [
          "full",
          "melody"
        ],
        "type": "string"
      }
    },
    {
      "path": [
        "abc"
      ],
      "group": "request",
      "required": false,
      "schema": {
        "default": "",
        "maxLength": 32768,
        "type": "string"
      },
      "max_bytes": 131072,
      "multiline": true,
      "visible_when": {
        "score_source": "provided"
      }
    },
    {
      "path": [
        "composition",
        "seed"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 0,
        "maximum": 9007199254740991,
        "minimum": 0,
        "type": "integer"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "composition",
        "max_abc_tokens"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 8192,
        "maximum": 20000,
        "minimum": 1,
        "type": "integer"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "composition",
        "temperature"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 0.7,
        "maximum": 5,
        "minimum": 0,
        "type": "number"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "composition",
        "top_p"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 0.9,
        "maximum": 1,
        "minimum": 0.01,
        "type": "number"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "composition",
        "top_k"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 30,
        "maximum": 32768,
        "minimum": 1,
        "type": "integer"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "composition",
        "repetition_penalty"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 1.005,
        "maximum": 10,
        "minimum": 0.01,
        "type": "number"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "composition",
        "penalty_window"
      ],
      "group": "composition",
      "required": false,
      "schema": {
        "default": 100,
        "maximum": 20000,
        "minimum": 1,
        "type": "integer"
      },
      "visible_when": {
        "score_source": "generate"
      }
    },
    {
      "path": [
        "semantic",
        "seed"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "default": 0,
        "maximum": 9007199254740991,
        "minimum": 0,
        "type": "integer"
      }
    },
    {
      "path": [
        "semantic",
        "max_duration"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "default": 30,
        "maximum": 120.0,
        "minimum": 0.04,
        "type": "number"
      }
    },
    {
      "path": [
        "semantic",
        "temperature"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "default": 1.0,
        "maximum": 5,
        "minimum": 0,
        "type": "number"
      }
    },
    {
      "path": [
        "semantic",
        "top_p"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "default": 0.95,
        "maximum": 1,
        "minimum": 0.01,
        "type": "number"
      }
    },
    {
      "path": [
        "semantic",
        "top_k"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "default": 100,
        "maximum": 32768,
        "minimum": 1,
        "type": "integer"
      }
    },
    {
      "path": [
        "semantic",
        "repetition_penalty"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "default": 1.2,
        "maximum": 10,
        "minimum": 0.01,
        "type": "number"
      }
    },
    {
      "path": [
        "semantic",
        "cfg_scale"
      ],
      "group": "semantic",
      "required": false,
      "schema": {
        "anyOf": [
          {
            "maximum": 100,
            "minimum": 0,
            "type": "number"
          },
          {
            "type": "null"
          }
        ],
        "default": null
      }
    },
    {
      "path": [
        "acoustic",
        "seed"
      ],
      "group": "acoustic",
      "required": false,
      "schema": {
        "default": 0,
        "maximum": 9007199254740991,
        "minimum": 0,
        "type": "integer"
      }
    },
    {
      "path": [
        "acoustic",
        "steps"
      ],
      "group": "acoustic",
      "required": false,
      "schema": {
        "default": 32,
        "maximum": 64,
        "minimum": 1,
        "type": "integer"
      }
    },
    {
      "path": [
        "acoustic",
        "cfg"
      ],
      "group": "acoustic",
      "required": false,
      "schema": {
        "default": 1.0,
        "maximum": 100,
        "minimum": 0,
        "type": "number"
      }
    },
    {
      "path": [
        "acoustic",
        "sampler_name"
      ],
      "group": "acoustic",
      "required": false,
      "schema": {
        "default": "dpm_2",
        "maxLength": 80,
        "minLength": 1,
        "type": "string",
        "enum": [
          "dpm_2",
          "euler"
        ]
      }
    },
    {
      "path": [
        "acoustic",
        "scheduler"
      ],
      "group": "acoustic",
      "required": false,
      "schema": {
        "default": "sgm_uniform",
        "maxLength": 80,
        "minLength": 1,
        "type": "string",
        "enum": [
          "sgm_uniform"
        ]
      }
    },
    {
      "path": [
        "acoustic",
        "denoise"
      ],
      "group": "acoustic",
      "required": false,
      "schema": {
        "default": 1.0,
        "maximum": 1,
        "minimum": 0,
        "type": "number"
      }
    }
  ],
  "automatic_cfg": {
    "with_score": 1.0,
    "without_score": 1.01
  },
  "seed_policy": "three-explicit-browser-safe-integers"
}
