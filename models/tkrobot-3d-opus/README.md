# T Krobot 3D model

A rigged, animated 3D version of T Krobot, measured from `stickers/happy.png` and posed from the other stickers. The legs are slimmer than in `happy.png`, because most stickers draw them that way.

| File | What it is |
| --- | --- |
| `tkrobot.glb` | Skinned model with 17 animation clips and 6 face morph targets |
| `viewer.html` | Self-contained viewer: open it in a browser, no server or network needed |
| `print/tkrobot-on-base.stl` | Watertight single piece on an oval base, 120 mm tall, millimetres, Z up |
| `print/tkrobot-{black,grey,white,red,base}.stl` | The same piece split by colour for multi-material printing; import them together as one object |
| `renders/` | Reference renders, and `tkrobot-plushie-square.mp4` and `tkrobot-plushie-vertical.mp4`: 16-second looping clips for social media |

The 3D model (`tkrobot.glb`) is free for personal and classroom use. Do not sell it, or suggest that Tinkertanker endorses what you make with it.

## Rig

The model faces +Z, stands on y = 0 and is about 1.07 units tall. `L` and `R` are the robot's own left and right.

- `root` moves the whole figure; `body`, `chest` and `head` follow in that order.
- `arm_L_1..8` and `leg_L_1..6` are bone chains, because the stickers draw limbs as smooth hoses with no joints. Spread a bend across the chain; bones point along local +Y.
- `hand_L` carries `thumb_L` with a `thumb_tip_L`, and three fingers, each a chain of `finger_1_L`, `finger_1_mid_L` and `finger_1_tip_L`. Fingers continue inside the palm, so to curl one, bend `mid` and `tip` 90° each and slide `finger_1_L` outwards. `thumbsup` shows a finished fist.
- `lens_L` and `lens_R` scale the glasses: tall for shock, flat for a blink or an unimpressed look.
- Some clips scale `body`, `chest`, `head` and `hand` by a few percent, up to 15% for the hands, and stretch the tips of curled fingers, because the stickers vary those sizes. Keep the scale channels when retargeting.
- The `face` mesh has morph targets `happy`, `sad`, `glare`, `sus`, `ded` and `snooze`. All at zero is the default blank stare.
- The black line is the separate `outline` mesh. Hide it for a plain toy look.

Clips are named after the stickers they recreate, and frame 0 of each is the sticker's pose. `idle` is the exception.

## Printing

The arms, hands and glasses overhang, so print with supports. The files slice cleanly in PrusaSlicer, but nobody has printed one yet.

## Rebuild

```sh
npm ci
npm run build
```

This rewrites the `.glb`, the viewer and the STL files. Poses live in `src/poses.mjs`, in sticker pixel coordinates. `src/stickers/` holds small copies of the pack for the viewer's pose buttons.

The viewer accepts `#pose=greetings&view=side&face=Happy&still`; `still` freezes the pose on its sticker frame.
