# Game Synopsis: Tactical Dual-Mode Sandbox

## Core Concept
A functionality-first tactical game combining:
- **Rainbow Six (1998):** Top-down tactical planning, waypoints, and Go-Code (`G`).
- **Ready or Not / SWAT / Zero Hour / Counter-Strike:** Tight room-clearing/CQB and crisp, high-lethality gunplay (no bullet sponges).
- **Payday & GTA:** Heist/objective runs, heat/response escalation, and getaway car chases (driver + gunner roles, police/military pursuit).
- **Two Factions & Moral Standing:** Order (blue) vs. Outlaw (red), plus a Moral Standing layer (`Rat < -30`, `Normie -30..+30`, `Enforcer > +30`) starting everyone as a Normie.

## Dual-Mode Squad Control (Single Simulation)
- `Tab` switches between **Top-Down Tactical Mode** and **First-Person Commander Mode** without resetting unit positions, health, inventory, or round state.
- Both modes drive the exact same squad units (`1 Commander + AI squadmates`).

## Dynamic Scale, Maps & Tournament Queue
- Squad count (`squadsPerFaction`) scales by map/scenario size (1v1 compact CQB up to 3v3+ or larger chases), with AI Commanders filling open slots.
- Maps use clean, color-coded greybox primitives (blue = Order, red = Outlaw, orange = doors, green = objective/extraction, grey = walls/grid) built from reusable room modules rather than raw Google Earth tiles (which lack interior rooms and clean close-range collision).
- Between rounds, players rotate via a first-come, first-served queue with **no back-to-back** turns (unless no other players are waiting), spectating from the top-down view until everyone has played once and votes on the next mode.
