# VRM Model Directory

Place a local `.vrm` avatar file in this directory to enable 3D avatar rendering in the Jarvis web client.

By default, the client looks for:

```text
/models/avatar.vrm
```

You can override the model path without modifying code by setting the frontend environment variable:

```text
NEXT_PUBLIC_VRM_MODEL_URL=/models/your-model.vrm
```

When no model file is present (or if WebGL / model loading fails), the UI automatically falls back to the existing LiveKit `AudioVisualizer`.

No final character identity, branding, or permanent avatar asset is committed here yet.
