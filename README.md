# NKON Battery for BMW iDrive 7

Shows the high-voltage battery's charge as a logo with a battery in it, over the battery gauge on the
instrument cluster. For plug-in hybrids with the digital cluster.

**Early version, not yet confirmed in a car.** Try it while parked, and check that no warning light or other
symbol is hidden behind the picture. Unofficial, and not made or approved by BMW or NKON. Use at your own risk.

## Install

In the MGU Store:

1. Add the source `robertnisipeanu/idrive-apps` and install **Cluster renderer**.
2. Add this repository as a source, choose **Releases** and install **NKON Battery**.
3. Open the app and turn on **Show on the cluster** in Settings (it is off at first).

The charge comes from a signal if the car sends one, else from the battery unit with a read-only diagnostic request
every 10 seconds. Nothing is written to the car, and nothing is read once it is locked. While there is no charge, the
picture hides and BMW's own gauge shows.

## Build

The app builds with [idrive7-apps](https://github.com/cauliflowermossgrape/idrive7-apps): copy
`apps/nkon_battery` into its `apps` folder and run `python kit/tools/build.py nkon_battery` there.

**Never publish that package as it is: it contains BMW's SDK.** Make the release files with:

    python tools/make_release.py <idrive7-apps>/dist/nkon_battery@<version>.tgz

After changing a picture in `icons`, run `python icons/make_battery_art.py` (needs Pillow).

## Licence

The code is MIT, with parts by others: see [NOTICE](NOTICE). The NKON name and logo belong to their owner and
are not covered by that licence.
