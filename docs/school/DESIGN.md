# Design: how RoboDisce looks and moves

![Style](img/Style.png)

**Goal.** Easy to read, one clear next step per screen, little text. The robot is the picture; everything around it is calm.

This replaces the older "Nameplate" design. David rejected it. Do not bring back framed plates, narrow letters, beige or rust. The first RoboDisce colours (teal and yellow) are gone too.

## 0 Name and logo

**RoboDisce**: *robo* = robot, *disce* = Latin for "learn!".

The **D is a gripper that holds a part**. It stands inside the word, and alone it is the symbol.

| File in `logos/` | Use |
|---|---|
| `robodisce-wordmark.svg`, `-on-dark` | Menu, sign-in. At least 20 px high |
| `robodisce-symbol.svg`, `-on-dark` | From 32 px |
| `robodisce-symbol-small.svg` | Up to 24 px, simpler shape |
| `robodisce-favicon.svg`, `robodisce-app-icon.svg` | Browser tab, home screen |
| `-black`, `-white` | One colour only: print, stamp, engraving |

Space around it: at least the size of the pink part. Do not turn, stretch, outline or recolour it, and never put the symbol next to the word (the D is already in it).

## 1 Colours: monochrome and one accent

David chose the palette "Monochrome + Accent" on 2026-12-28. Black, three greys, one pink.

| Name | Value | Used for |
|---|---|---|
| Black | `#272727` | Text, main button, progress, switch that is on, top bar of ArmCtrl |
| Dark grey | `#5F5D5B` | Secondary text. Not in the palette, but `#7C7B79` is too light for small text (4.2:1 on white) |
| Grey | `#7C7B79` | Outlines of fields and buttons, switch that is off |
| Light grey | `#C0BCB9` | Lines in ArmCtrl |
| Warm grey | `#D5CDCB` | Lines between rows |
| **Pink** | `#F2B5BA` | The accent: selected entry in the menu, "something is waiting for you", Hand in, joints of the logo |
| Light pink | `#F9DDE0` | Circles with initials, class code, chosen picture |
| Ground | `#F3F0EF` | Page |
| White | `#FFFFFF` | Blocks and side menu |
| Red | `#C62828` | E-STOP, error, ended licence. Nothing else |

- Text on pink is always black (about 8:1). Never pink text on white: it can't be read.
- "Done" is a black tick, not green.
- Pink is rare. If more than three things on a screen are pink (rows of a table count as one), take some away.
- Text has at least 4.5:1 contrast. Edges of controls have at least 3:1.
- Colour never carries the meaning alone. A symbol or a word stands next to it.
- No gradients, no shadows, no glass.
- **ArmCtrl has the same colours** (in `task-mode.patch`). Colours with a meaning stay: robots and parts, axes X Y Z, curves, the colours of the program text, amber for warnings, red for alarms.

## 2 Letters

**Atkinson Hyperlegible Next**, made for people who see poorly (files in `screens/fonts`, SIL Open Font License, keep `OFL.txt`). Host the files yourself. Loading them from Google sends every student's IP address there.

| Use | Size, weight |
|---|---|
| Points, class code | 56, 700 |
| Next task, numbers of the profile, title of the sign-in | 40, 700 (28 on a phone) |
| Screen title, the most important block, totals | 28, 700 |
| Block title, name in a list that waits | 20, 700 or 600 |
| Text, buttons | 18, 400 to 600 |
| Bottom menu on the phone, heads of tables | 15 |

These six sizes are the type scale (`--s` to `--3xl` in `css/school.css`). No other size. The sizes in `screens/*.html` are older (David, 2026-12-28).

Line height 1.5 for text and 1.2 for titles. Lines of running text stay under about 75 characters. Sentence case. Nothing under 14.

The simulator keeps its own fonts and its dense layout. It is a working tool, not a web page.

## 3 Layout

- **Hierarchy: one thing per screen is seen first.** Student home: the next task. Tasks: the first one to do. Teacher home: what waits for a review. Students: the totals. Settings: the class code. Licences: open requests. It is the largest and has the black button. What only informs is smaller. What is rarely needed ("Replace code", "Delete my account") is a quiet underlined word.
- **8-point grid:** spaces and heights are 8, 16, 24, 32, 40, 48, 56 or 64. 4 only inside small parts.
- **Sign-in: the robot fills the whole window**, the form stands on a plain white block. Up to 900 pixels the picture is above the form. Only here.
- No glass, no ambient light.

- **Side menu on the left, never tabs at the top.** Icon and word, 208 wide. Student: Home, Tasks. Teacher: Home, Students, Settings. Nothing else goes in there.
- On a phone the same menu is a bar at the bottom, and the buttons of the page go below the title.
- **Name at the top right** opens the profile.
- The page always fills the window. No fixed maximum width. From 1800 pixels everything is 1.25 times larger, so the space becomes readable text and not emptiness.
- Blocks: white, radius 12, inside 24, gap 24. No block inside another block.
- Buttons and fields: 48 high, radius 8. One black button per area.
- Tables are for real tables. They scroll sideways inside their own box on a phone.

## 4 Pictures

Always real pictures from the simulator, drawn by the simulator. No stock photos, no invented robots. Each task shows its own cell.

**Label next to the logo:** 32 high, bold 15. Student `#F9DDE0`, teacher `#D6E4F2`, school admin `#D8EAD6`, administrator black with white letters. Text sizes since 2026-12-29: 15, 18, 20, 28 and the two big ones, for easier reading.

## 5 Movement

Movement explains something or answers a press. There are only these:

| Where | What happens | Time |
|---|---|---|
| Sign in and next task | The robot does the job, `pick-wide.webp` and `pick-loop.webp` in `img/school/` | loop |
| Check in a task | Ticks appear one after the other, 200 ms each | 120 ms apart |
| Edit the dashboard | A block opens or closes, the others move over | 200 ms, ease-out in, ease-in out |
| Progress | The bar grows once when the page opens | 300 ms, ease-out |
| Buttons and switches | Pressed state | 100 ms |
| Dialog | Fades in and moves up 8 px | 200 ms |
| New page | The blocks come up one after the other, 50 ms apart, the title comes from the left | 320 ms |
| Icons, pictures | Move or grow a little under the mouse | 180 ms |

- Only `opacity` and `transform`, except the progress bar.
- With `prefers-reduced-motion: reduce` nothing moves. The robot clip becomes a still picture (`pick-wide.jpg`, `pick.jpg`).
- No counting numbers, confetti, bouncing, or fade-in while scrolling.
- The clip has a pause button in its corner.

## 6 Words

Short, the words of a student. A button says what happens: "Open task", "Hand in", "Join". No welcome texts, no slogans, no explanation of what the page is. If a sentence can go and nobody misses it, it goes.

## 7 Before a screen is finished

1. Can a student say within three seconds what to do next?
2. Which word or element can go?
3. Look at 390, 768, 1440 and 1920 pixels. Nothing is cut off and there is no sideways scrolling.
4. Use it with the keyboard only.
5. Compare it with the picture in `img/`.

## Sources
- Google Classroom shows due work first and hides empty parts: https://support.google.com/edu/classroom/answer/17231999
- Menu at the left, easy to scan: https://www.nngroup.com/articles/vertical-nav/
- Contrast and target size: https://www.w3.org/TR/WCAG22/
- Line length and line height: https://design-system.service.gov.uk/styles/layout/
- Wide windows: https://developer.android.com/develop/adaptive-apps/guides/canonical-layouts
- Editable dashboards need a good start layout: https://www.nngroup.com/articles/customization-of-uis-and-products/
- Moodle's dashboard with an editing mode: https://docs.moodle.org/503/en/Dashboard
- Animation times: https://www.nngroup.com/articles/animation-duration/
