# Visual Design System & UX Specification — When Should I Travel? (_Milloin liikkeelle_)

**Document status:** Approved baseline  
**App Name:** **When Should I Travel?** (EN) / **Milloin liikkeelle** (FI)  
**Component Library:** **Mantine 9** (`@mantine/core`, `@mantine/hooks`)  
**Color Scheme:** Figma Color Scheme 20 — **Calcite**  
**Typography:** **Open Sans** (Google Fonts)  
**Target Devices:** Modern iPhone, iPad, and MacBook (Light & Dark mode following system appearance)

---

## 1. Voice & Tone (Playful Nordic Clarity)

The experience should feel **warm, reassuring, and lightly playful** — like a savvy Finnish friend glancing at the road forecast before you grab your car keys.

- **Sprinkle a few tasteful wordplays / puns — never too many:** Keep it to 2–3 subtle moments (empty state, loading state, all-clear summary, or login subtitle).
- **Never joke about active hazards:** When ice, freezing rain, heavy sleet, or a severe warning is detected, switch immediately to crisp, unambiguous, actionable safety language.
- **Examples:**
  - _Loading (EN):_ `"Checking the road ahead so you don't slip up…"`
  - _Loading (FI):_ `"Tarkistetaan keli, ettei matka mene liukkaasti metsään…"`
  - _All-clear result (EN):_ `"Looking clear — smooth driving ahead, no skates required."`
  - _All-clear result (FI):_ `"Keli näyttää selkeältä — ei tarvitse luistella perille."`
  - _Empty state (EN):_ `"Pick a route and let's shed some light on the best time to roll."`
  - _Empty state (FI):_ `"Valitse reitti, niin valaistaan paras hetki lähteä liikkeelle."`

---

## 2. Color Palette — Calcite

Base palette sourced verbatim from [Figma Website Color Schemes — Color Scheme 20: Calcite](https://www.figma.com/resource-library/website-color-schemes/#color-scheme-20-calcite):

| Swatch               | Hex       | Role in Calcite                                                                             |
| -------------------- | --------- | ------------------------------------------------------------------------------------------- |
| **Calcite Stone**    | `#DDDCDB` | Warm light neutral — primary light-mode canvas / subtle borders & secondary surfaces        |
| **Calcite Ember**    | `#FD7B41` | Vibrant warm orange — primary brand accent, active focus states, recommended highlight      |
| **Calcite Peach**    | `#EDBF9B` | Soft warm peach — gentle highlights, badge fills, soft hover/selection tints                |
| **Calcite Charcoal** | `#3C4044` | Deep warm charcoal slate — primary light-mode ink, dark-mode elevated surface, map controls |

> **Accessibility note (WCAG 2.1 AA):** `#FD7B41` provides strong visual emphasis for buttons, badges, and map accents (paired with dark `#1E2023` ink on filled buttons for ≥ 6.2:1 contrast). For small text links on light surfaces, use `#C84E17` (contrast ≥ 4.6:1 on white).

---

## 3. Semantic Theme Tokens (Mantine + Light & Dark Mode)

Mantine's `MantineProvider` uses `defaultColorScheme="auto"` (synced with `prefers-color-scheme`) plus a persisted user override (`system` | `light` | `dark`), injecting custom Calcite CSS variables and a 10-step `calciteEmber` & `calciteNeutral` color scale.

### 3.1 Light Mode (Default in Daylight)

| CSS Token              | Hex       | Usage                                            |
| ---------------------- | --------- | ------------------------------------------------ |
| `--bg-canvas`          | `#F5F4F3` | Main app background (softened tint of `#DDDCDB`) |
| `--bg-surface`         | `#FFFFFF` | Mantine `Paper` / `Card` panels, inputs          |
| `--bg-subtle`          | `#DDDCDB` | Secondary surfaces, timeline track, subtle pills |
| `--border-default`     | `#CECDCB` | Card & input dividers                            |
| `--text-primary`       | `#232629` | Primary headings & body copy                     |
| `--text-secondary`     | `#52575C` | Metadata, timestamps, distances                  |
| `--brand-primary`      | `#FD7B41` | Primary buttons, selected departure slot bar     |
| `--brand-primary-text` | `#C84E17` | Accessible accent text / links on light surfaces |
| `--brand-on-primary`   | `#1E2023` | High-contrast dark ink on `#FD7B41` buttons      |
| `--brand-soft`         | `#EDBF9B` | Highlight pills, daylight ribbon, active tint    |
| `--brand-soft-bg`      | `#FAF0E7` | Recommended departure card warm tint             |

### 3.2 Dark Mode (Low-Glare Nighttime Planning)

| CSS Token              | Hex       | Usage                                               |
| ---------------------- | --------- | --------------------------------------------------- |
| `--bg-canvas`          | `#1E2023` | Deep charcoal canvas derived from `#3C4044`         |
| `--bg-surface`         | `#2B2E32` | Cards, drawers, sidebar panels                      |
| `--bg-subtle`          | `#3C4044` | Calcite Charcoal — elevated controls, inputs, chips |
| `--border-default`     | `#4D5258` | Subtle panel borders                                |
| `--text-primary`       | `#F3F2F1` | High-legibility warm off-white text                 |
| `--text-secondary`     | `#B8B6B4` | Secondary labels & metadata                         |
| `--brand-primary`      | `#FD7B41` | Calcite Ember — vibrant primary accent              |
| `--brand-primary-text` | `#FD9668` | Accessible warm orange links on dark surfaces       |
| `--brand-on-primary`   | `#1E2023` | Dark ink on `#FD7B41` buttons                       |
| `--brand-soft`         | `#EDBF9B` | Calcite Peach — secondary highlights & icons        |
| `--brand-soft-bg`      | `#46382E` | Subtle warm card tint for recommended slot          |

### 3.3 Safety & Hazard Semantic Palette (Map & Timeline)

Always paired with an icon and text label so color is never the sole indicator:

| Condition Tier         | Score Range           | Light Mode Fill | Dark Mode Fill | Usage                                                              |
| ---------------------- | --------------------- | --------------- | -------------- | ------------------------------------------------------------------ |
| **Good / Safe**        | 80–100                | `#2E7D5B`       | `#4CAF82`      | Clear roads, light/no precipitation, favorable visibility          |
| **Moderate / Caution** | 55–79                 | `#D9822B`       | `#EDBF9B`      | Wet near-freezing, light snow, moderate wind, twilight             |
| **Poor / Hazardous**   | 30–54                 | `#FD7B41`       | `#FD7B41`      | Slippery/slushy roads, heavy snow/sleet, active disruption         |
| **Severe / High Risk** | 0–29                  | `#C43B2B`       | `#E85D4A`      | Icy/very poor driving condition, freezing rain, severe FMI warning |
| **Darkness Indicator** | Solar $\le -12^\circ$ | `#3C4044`       | `#7B8694`      | Nautical dusk / nighttime overlay on timeline & badges             |

---

## 4. Typography — Open Sans

Loaded from [Google Fonts — Open Sans](https://fonts.google.com/specimen/Open+Sans) (weights `400`, `500`, `600`, `700`, Latin + Latin-Extended for Finnish `ä`, `ö`, `å`), configured globally on Mantine's theme (`fontFamily` & `headings.fontFamily`).

- Apply `font-variant-numeric: tabular-nums` to all departure times, ETAs, durations, distances, temperatures, and safety scores.

---

## 5. Component Library — Mantine 9 (`@mantine/core`)

**Selected Library:** **Mantine 9** (`@mantine/core` + `@mantine/hooks` + `lucide-react` icons).

- **Why Mantine:** Strong iOS/iPadOS/macOS Safari support via native CSS variables and `color-scheme`, automatic light/dark mode (`defaultColorScheme="auto"`), zero Tailwind requirement, and batteries-included primitives:
  - `Autocomplete` / `Combobox` — Finnish start & destination address search
  - `SegmentedControl` — 12h / 24h horizon selector, EN / FI toggle, Light / Dark / Auto theme switcher
  - `Switch` — Safety preference toggles (_Avoid dark driving_, _Extra cautious on ice & snow_, _Flag minor roadworks_)
  - `Alert` — Missing road-condition data banner on smaller roads (with inline _"Check substitute main-road route"_ action) and severe FMI warnings
  - `Drawer` & `Modal` — iPhone settings/favorites drawers and Fintraffic road camera full-size image lightbox
  - `Card`, `Badge`, `Tooltip`, `ActionIcon`, `Skeleton`, `Tabs` — Recommendation hero card, hazard interval cards, and responsive route details

---

## 6. Responsive Layout & Core Views

- **iPhone (`< 768px`, portrait & PWA Home Screen):** Compact safe-area header (`Milloin liikkeelle` / `When Should I Travel?`), search & time-window controls (`Earliest start`, `Latest arrival`), pinned Recommended Departure Hero Card, horizontally scrollable 30-min timeline, interactive map, and chronological hazard cards with inline Fintraffic camera thumbnails.
- **iPad (`768px – 1199px`):** Two-pane layout — scrollable planner + hazard details column (`380px`) alongside the interactive route map and bottom 30-min timeline.
- **MacBook (`≥ 1200px`):** Full-viewport workspace — left sidebar (`420px`) for trip inputs, earliest/latest bounds, favorites, toggles, recommendation, and hazard schedule; right canvas for the interactive Mapbox map (auto light/dark basemap) and full-width 30-min departure comparison timeline.
- **Route Details & Small-Road Fallback:** When a route uses smaller roads lacking Digitraffic road-condition coverage, an explicit Mantine `Alert` notifies the user and offers a button inside route details (_"Check substitute main-road route"_ / _"Hae korvaava päätiereitti"_) to fetch and inspect a main-road alternative that has road-condition telemetry.
