# Animation credits

| Files | From | Licence |
|---|---|---|
| `idle/idle_loop.vrma` | [pixiv ChatVRM](https://github.com/pixiv/ChatVRM) | MIT, see `LICENSE-ChatVRM.txt` |
| `idle/AtEase.vrma`, `idle/IdleProud.vrma` | [The 100STYLE Dataset - Ian Mason](https://www.ianxmason.com/100style/). Trimmed, head angle raised, floor height moved and converted to VRMA by [zrb-avatar](https://github.com/state-alchemists/zrb-avatar) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Credit required |
| `speaking/Conversing.vrma`, `gestures/Yes.vrma`, `gestures/OpenPalm.vrma`, `gestures/Interact.vrma`, `dance/Dance.vrma` | [Quaternius Universal Animation Library](https://quaternius.com/packs/universalanimationlibrary.html) 1 and 2, converted to VRMA by zrb-avatar | CC0 |

The page shows this line in Settings. Keep it there if you share the app:

> Idle poses adapted from The 100STYLE Dataset - Ian Mason (CC BY 4.0).

## A wave or greeting

None is included, because I found no greeting clip that may be shared. pixiv's free
[VRoid motion pack](https://vroid.booth.pm/items/5512385) has one, with six other motions.
Its terms allow use with the credit "Character animation credits to pixiv Inc.'s VRoid Project"
and forbid redistributing the files. If you download it, put the files in `animations/mine/`,
which Git ignores. Then add the greeting under `gestures` in `behaviour/body.json`, as
`"wave": "animations/mine/FILE.vrma"`, and add `[wave]` to the gesture list in
`behaviour/body-tags.md`.
