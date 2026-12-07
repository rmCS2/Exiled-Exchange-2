# poe-trade-tessel-wayland

Linux Wayland ports of two Path of Exile trade overlays, built for the
[Tessel DE](https://github.com/GloriousEggroll/tessel-desktop) desktop (and, for one
of them, KDE). Each port lives on its own branch, with its own README (`docs/tessel.md`)
and its own AppImage build.

| Branch | Game | App | Desktop | Status |
| --- | --- | --- | --- | --- |
| [`poe2-tessel`](../../tree/poe2-tessel) | Path of Exile 2 | [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) | Tessel DE | Working, tested |
| [`poe1-tessel`](../../tree/poe1-tessel) | Path of Exile 1 | [Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) | Tessel DE | Ported from `poe2-tessel`, **not tested yet** |
| [`poe2-kde-wayland`](../../tree/poe2-kde-wayland) | Path of Exile 2 | [Exiled Exchange 2](https://github.com/Kvan7/Exiled-Exchange-2) | KDE Plasma (Wayland) | Older, KDE only |

## Getting a build

Open the **Actions** tab, pick the latest run for the branch you want, and download the
AppImage under *Artifacts*. Then follow `docs/tessel.md` on that branch for the
requirements (`wlrctl`, `wl-clipboard`, `ydotoold`, `input` group) and the window rule
that Tessel needs.

## How the branches relate

- `poe2-tessel` and `poe2-kde-wayland` follow Kvan7's stable `master`.
- `poe1-tessel` follows SnosMe's stable `master`.
- `master` is the fork's original copy of Kvan7's `master` (kept for syncing).

## Credits

All the real work is upstream: Exiled Exchange 2 by Kvan7 and Awakened PoE Trade by
SnosMe, both under their own licenses. These branches only add Wayland/Tessel support.
