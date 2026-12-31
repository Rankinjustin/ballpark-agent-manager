# Spec 05: Football

Status: Built and approved by the owner (2026-12-31)

## In plain words

A setting turns the ballpark into a football stadium that looks like Green Bay's. The players wear helmets and pads and practice
football. Everything else stays: sessions, jobs, cards, replies, GitHub issues. Baseball stays as it is and can be switched back on at
any time.

## Switching

The setting that exists today picks the sport, because every roster belongs to one:

| `roster` in `ballpark.local.json` | Shows |
|---|---|
| `brewers2026` (as today, also when nothing is set) or `fictional` | baseball |
| `packers2026` or `fictional-football` | football |

It counts after a restart of the app. **Nobody gets lost in the switch:** a session or job whose player isn't in the new roster gets a
free player of it. (Today such a session would be dropped.)

## What the field shows

| What the agent does | Baseball | Football |
|---|---|---|
| Works | fielding drills | the drill of his position group, see below |
| Runs tests | batting cage, bullpen | the end zone, see below |
| Needs the owner, or has a result | line at the manager | line at the head coach on the sideline |
| Free, or done | dugout | bench on the sideline |
| Broke down | trainer's room | blue medical tent |

**Tests in the end zone,** at the goal posts: kickers kick field goals, quarterbacks throw into a net, everyone else runs in and
catches a pass.

**Drills:**

| Group | Drill |
|---|---|
| Quarterbacks | drop back and throw to a receiver |
| Receivers, tight ends | run a route and catch |
| Running backs | quick feet over bags, with the ball |
| Offensive line | blocking sled |
| Defensive line | tackling dummy |
| Linebackers | shuffle over bags, then a tackle on the dummy |
| Defensive backs | backpedal, turn, break on the ball |
| Kicker, punter, long snapper | kick, punt, snap |
| Everyone | stretching, catch with a partner |

## The stadium

- An open bowl with metal benches all around, box seats and two big scoreboards above the end zones, brick outside, no roof.
- Grass with yard lines, hash marks, numbers, painted end zones and yellow goal posts. Low padded walls behind the end zones.
- The scoreboard shows the same lines as today.
- Sky, light, grass and fans come from the ballpark, with other colours.

## The players

- The bodies of spec 04 with new clothes: gold helmet with a face mask, green jersey over shoulder pads, gold pants, cleats, and big
  numbers front and back. Linemen are big, receivers and backs are lean.
- Head coach and assistants wear a cap and a jacket.
- **Roster:** the Packers' active roster (53 players, week 17 of 2026) from [nflverse](https://github.com/nflverse/nflverse-data)
  (CC BY 4.0, credited in the README). 25 of them are the regulars, with every group among them; the rest come in when more agents work.

## Limits

- **Baseball doesn't change:** same look, same drills, same tests.
- **Real names and logos, made-up faces.** The stadium's and the team's names are written where they really are, and the "G" is on
  helmets, midfield and boards. Nobody's real face is used, and nothing suggests that the team or the league has to do with this.
- **Graphics load:** no more triangles than the ballpark in the same kind of view. The page draws nothing when nobody moves, and loads
  only the files of its own sport.
- **Files:** at most 15 MB in `client/public/look`, both sports together, all of it public domain. The logo is too: it is too simple
  for copyright ([Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Green_Bay_Packers_logo.svg)). It is still a trademark,
  so the README says that this is an unofficial fan project, and the owner is asked by name before it is pushed.
- **What moves is true** (constitution, principle 2). That page and the README get the football words in the same step.

## Steps

The owner looks after steps 2 and 3, before the rest is built.

1. **Take the sports apart.** Everything about baseball goes behind one switch. Nothing looks different.
2. **The stadium**, as a picture.
3. **One finished football player**, as a picture.
4. **All drills, all players, the coach**, checked, then live.

## Acceptance checks

- [x] F1. After step 1 the ballpark looks and works as before: same pictures, all tests pass.
- [x] F2. Changing `roster` and restarting changes the sport, and changing it back brings the ballpark back.
- [x] F3. With a terminal session, a running job and a finished card open, a switch loses none of them.
- [x] F4. The owner approves the stadium, then the player, then the whole.
- [x] F5. In every drill the ball meets the hands or the foot, and sled and dummies are hit where they stand.
- [x] F6. All six states can be told apart from the default view.
- [x] F7. Triangles, still-page pictures and requests are within today's limits.
- [x] F8. No page, card or message says "dugout" or "ballpark" in football. (test)

## Not in this spec

- Whole plays or games with two teams, a score, snow or night games.
- A switch on the page itself. It can come later; the setting does the job.
- Other teams.

## Decided with the owner

1. One app for both sports, and a setting picks one. (2026-12-30)
2. Real names and logos in football, not stand-ins: this makes no money. (2026-12-30) Baseball keeps its rule of no logos until the
   owner says otherwise.
