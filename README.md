[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ajatpatrick/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ajatpatrick/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

# Token Launch Radar

A token launch radar built for make.fun's "Build the best token launch radar" bounty. The program (`main.ts`, Node standard library only) reads a sealed DefiLlama snapshot of 758 protocols and ranks the pre-token ones by implied value, each with a concrete plan for farming it.

The implied value model is computed entirely from the snapshot's own figures: a protocol's TVL is multiplied by the median market-cap-to-TVL multiple of tokenised protocols in the same category (with a snapshot-wide fallback for thin categories), then adjusted for seven-day TVL growth, for how long the protocol has run with no token, and for how many chains it spans. Protocols whose token already trades are shown separately at their real market values.

The board covers every protocol on the snapshot's watchlist plus early pre-token protocols below the watchlist floor: 178 ranked rows, each carrying six farm steps with tiered capital, per-chain network costs and a hold period. The dashboard it writes is a single offline page: a sortable, filterable board, a detail view per protocol with the full model breakdown, and a live view of already-tokenised protocols.
