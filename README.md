# ![Awakener's Orb](https://web.poecdn.com/image/Art/2DItems/Currency/TransferOrb.png) Awakened PoE Trade (Tessel DE)

Fork of [Awakened PoE Trade](https://github.com/SnosMe/awakened-poe-trade) that runs on Linux with the [Tessel DE](https://github.com/GloriousEggroll/tessel-desktop) Wayland desktop. It is a price checking overlay for **Path of Exile 1** running through Steam/Proton.

This branch (`poe1-tessel`) follows the stable `master` releases of Awakened PoE Trade and only adds Wayland/Tessel support. Tested on Nobara 44 with Tessel.

## Getting started

1. Download the AppImage from the [latest `poe1-v` release](https://github.com/rmCS2/poe-trade-tessel-wayland/releases) (current: `poe1-v3.30-0.1`).
2. Install the requirements and add the window rule to your Tessel config.
3. Start Path of Exile 1 from Steam.

Requirements, the window rule, known limitations and troubleshooting are all in **[docs/tessel.md](./docs/tessel.md)**.

The other branches of this repository:

- `poe2-tessel`: Exiled Exchange 2 for Path of Exile 2 on Tessel
- `poe2-kde-wayland`: Exiled Exchange 2 for Path of Exile 2 on KDE Wayland

## Rendering

The overlay uses software rendering. On Tessel, the overlay window is now created
at the size of the primary display instead of 800x600, which fixes a dark, shadowed
square that could appear over the game.

The Tessel window rule is still required (see [docs/tessel.md](./docs/tessel.md)).

## Tool showcase

| Gem | Rare | Unique |
|-----|------|--------|
| ![](https://i.imgur.com/LTsH2DZ.png) | ![](https://i.imgur.com/2XL5Wl8.png) | ![](https://i.imgur.com/UTV6prE.png) |

## Development

See [DEVELOPING.md](./DEVELOPING.md) and the build steps in [docs/tessel.md](./docs/tessel.md#build-from-source).

## Acknowledgments

- [SnosMe/awakened-poe-trade](https://github.com/SnosMe/awakened-poe-trade), the app this is forked from
- [GloriousEggroll/tessel-desktop](https://github.com/GloriousEggroll/tessel-desktop)
- [libuiohook](https://github.com/kwhat/libuiohook)
- [RePoE](https://github.com/brather1ng/RePoE)
- [poeprices.info](https://www.poeprices.info/)
- [poe.ninja](https://poe.ninja/)
