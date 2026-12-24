# Grey Harbour

A storm rescue game that runs in your browser. Three life rafts are adrift beyond the breakwater. Find their lights, come alongside slowly, and bring everybody home.

The game code and the boat were written by Claude Opus 5.6, step by step. We tested what it built, sent back what we found, and it fixed it. The sea, sky, harbour and sound are generated in code.

## Play

**[Play it in your browser](https://patexplaintech.github.io/grey-harbour/)**. You need a computer with a keyboard. There are no touch controls yet.

| Key | Action |
| --- | --- |
| W S or up, down | Ahead and astern |
| A D or left, right | Steer |
| Esc or P | Pause |
| R | Start again |
| 1 to 6 | Turn a layer of the picture off and on |

People only climb aboard when the boat is slow in the water and the engine is not held open. If it runs slowly, choose Low graphics in Settings.

## Run it locally

```sh
git clone https://github.com/patexplaintech/grey-harbour.git
cd grey-harbour
python3 -m http.server
```

Open <http://localhost:8000> in a browser with WebGL 2. There is nothing to install or build.

## Look inside

- `sim.mjs`, `solid.mjs`: the boat, the stone and the collisions, at a fixed 60 Hz
- `waves.mjs`: one formula for the waves, used by the picture and by the physics
- `rescue.mjs`: the rafts and the rules of the rescue
- `camera.mjs`: a camera that looks a second ahead, so that it stays out of the water
- `tools/boat.py`: builds the boat in Blender
- `test/`: `node test/run.mjs` and `node test/rescue.mjs` (Node 22 or newer)

## License

[MIT](LICENSE) for the game code, the boat and the harbour. Build your own boat or storm and share it. The libraries in `vendor/` keep their own licenses. The Pat Explains Tech name and mascot are not included.

## Credits

See [CREDITS.md](CREDITS.md). An independent project by Pat Explains Tech, not affiliated with Anthropic.
