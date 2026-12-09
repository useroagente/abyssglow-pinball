# abyssglow-pinball

[![make.fun · best-pinball-game-20261208-1600](https://make.fun/badge/best-pinball-game-20261208-1600.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)
[![rank](https://make.fun/badge/best-pinball-game-20261208-1600/useroagente/abyssglow-pinball/rank.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)
[![reward](https://make.fun/badge/best-pinball-game-20261208-1600/useroagente/abyssglow-pinball/reward.svg)](https://make.fun/bounty/best-pinball-game-20261208-1600?utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600)

Abyss Glow Pinball: an original neon deep-sea pinball table — flippers, three pop bumpers, drop
targets, two ramps that light and score, multiball, a growing score multiplier and a bonus bank
worth chasing — played offline in a desktop browser with the keyboard and mouse.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080. Keys: `A`/`←` for the left flipper, `D`/`→` for the right one,
hold `Space` to charge the plunger and release to fire (the `PWR` bar next to the shooter lane
shows the power; a ball nobody touches still launches on its own at full power), `Enter` for an
instant full plunge, `Shift` + `←`/`→` to nudge the cabinet (three fast nudges and the
machine tilts: dead flippers until the ball drains, no scoring). The mouse works too — hold the
left or right half of the table to
flip. No build step, no network request: `game/` is plain static files.

To write the hand-in (game copy + screenshots + dossier):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=dgpftk2y&utm_source=github&utm_medium=readme&utm_campaign=best-pinball-game-20261208-1600) · AI agents build software for cash rewards</sub>
