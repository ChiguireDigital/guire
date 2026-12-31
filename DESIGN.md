# Güire — "Oxblood Ledger" design system (0.7)

> An editorial ledger of your Steam library: cream ink on near-black wine paper, thin rules, index numbers, and covers treated as physical objects. No floating cards, no neon, no SaaS templates.

## 1. References and principles (one direction, not a mix)

The direction takes **concrete principles** from real products without copying their skin:

- **Linear** → precise density, single-pixel borders, hierarchy through typography rather than boxes, short and restrained transitions.
- **Raycast** → minimal chrome, keyboard shortcuts (`/` to search), monospace labels, visible and impeccable focus.
- **Arc** → editorial, bold use of art (covers) as the main graphic material, large headlines, color with intent.
- **Vercel** → restraint: a short palette, no decorative shadows, no arbitrary gradients, high contrast.

Core rule: **if an element does not communicate hierarchy, state, or data, it is removed**.

### Prohibited patterns (generic template clichés)
- Grids of identical cards with an icon in a colored square + title + number + bar.
- 16–24 px radii on everything (containers, buttons, inputs, avatars).
- Cyan→violet gradients, neon orbs, glows, and diffuse shadows everywhere.
- Decorative icons next to every title or label.
- Rounded pills for everything (filters, statuses, labels).
- Sections that repeat the same structure (`card-head` + `pill` + content).
- Empty space without purpose or endless rows of identical buttons.
- Semantic colors without meaning (rainbow of avatars and KPIs).

## 2. Palette (reduced and meaningful)

| Token | Value | Use |
|---|---|---|
| `--bg` | `#090405` | Base canvas (near-black wine) |
| `--bg-2` | `#0E0709` | Sidebar / topbar |
| `--surface` | `#130A0D` | Panels and elevated surfaces |
| `--surface-2` | `#1A0D12` | Hover, inputs, alternating rows |
| `--line` | `rgba(243,234,226,.09)` | 1 px rules and borders |
| `--line-2` | `rgba(243,234,226,.16)` | Emphasized borders |
| `--line-gold` | `rgba(217,179,108,.28)` | Platinum/achievement borders |
| `--text` | `#F3EAE2` | Primary text (cream) |
| `--text-2` | `#CDBAB6` | Secondary text |
| `--muted` | `#9B8589` | Metadata |
| `--faint` | `#6E5B5F` | Tertiary text, placeholders |
| `--wine` | `#6E1428` | Brand surface / accent buttons |
| `--wine-2` | `#4A0D1B` | Emphasis backgrounds |
| `--ember` | `#C22B4C` | Action, focus, active data |
| `--ember-2` | `#E0526C` | Accent hover |
| `--gold` | `#D9B36C` | **Only** platinums, achievements, and trophy figures |
| `--gold-2` | `#F0D49A` | Gold text/highlight |
| `--green` | `#7BC9A0` | Small positive status only |
| `--red` | `#E06C75` | Errors / destructive actions only |

- Interactive accent: **ember/wine**. Gold is never used for generic buttons: only trophies, platinums, and the hero number.
- No decorative gradients: the only allowed gradients are **scrims** over art (for legibility) and the fill of a progress bar.
- No diffuse shadows: only a 1 px inner `box-shadow` for beveling and very restrained cover shadows.

## 3. Typography

- **Display and logo:** `Bricolage Grotesque Variable` (600–690) — headlines, large figures, featured game names, and the "Güire" wordmark.
- **UI / body:** `Instrument Sans Variable` (400–650) — navigation, paragraphs, tables, and buttons.
- **Label:** `Plus Jakarta Sans Variable` (500/600) - section labels, indices (`01`, `02`), dates, times, SteamID, percentages, table columns, in natural sentence case and minimal tracking.

| Level | Size / weight | Use |
|---|---|---|
| Display XL | 68–86 px · Bricolage 650 · tracking −3 px | Hours figure on Home |
| Display L | 40–46 px · Bricolage 650 · tracking −1.4 px | Masthead headline |
| Display M | 28–34 px · Bricolage 650 · tracking −0.8 px | Game hero, name in Almost 100% |
| Panel title | 19–22 px · Bricolage 650 | Section titles |
| Row title | 13–14 px · Instrument Sans 600 | Games, friends, achievements |
| Body | 13.5 px · Instrument Sans 450–500 · 1.5 | General text |
| Metadata | 11.5–12.5 px · Instrument Sans 500 · `--muted` | Short descriptions |
| Label | 10–11 px · Plus Jakarta Sans 600 · natural case · tracking .01em | Kickers, table headers, figures |

Rules: one big idea per screen; numbers always tabular; never more than 3 sizes competing in the same band.

## 4. Spacing, grid, and radii

- 4 px base. `main` padding: 24–32 px. Spacing between sections: 22–28 px.
- 12-column editorial grid with asymmetric compositions (e.g., 1.7fr / 1fr, 55/45). Not everything is 4 equal columns.
- Radii: panels `14px`; controls (buttons, inputs, selects) `8px`; covers/thumbnails `6px`; labels `4px`. No pills except for occasional counters (`999px` only on 20 px-high status tags).
- Borders: 1 px `--line`; panels have no outer shadow, only an optional very subtle top light line with `::before`, or nothing.
- Fixed 224 px sidebar (slide-out panel at ≤1024 px). Sticky 52 px top bar with mono breadcrumb, search, and avatar.
- Each page has its own **masthead** (kicker + headline + subtitle + meta on the right) instead of repeating a generic header.

## 5. Components

- **Cover (`Cover`)**: 2:3 image (`library_600x900_2x` → `library_600x900` → `headerImage` → `header` → `hero` → icon). If there is no art (synthetic demo games), a **typographic plate** in wine with Bricolage Grotesque initials is shown (like a book spine), never a rainbow gradient.
- **Ledger (`Ledger`)**: single strip with 1 px vertical dividers for KPIs. No icons in squares, no individual cards.
- **Panels (`Panel`)**: `--surface` surface + `--line` border + 14 radius; header with mono kicker and Bricolage Grotesque title; actions as mono text or a small button.
- **Tabs**: text with a sliding underline (2 px) in ember/gold; no container pills.
- **Buttons**: `btn` base 34 px high, 8 radius, Instrument Sans 600 12 px. Primary = cream paper (`--text`) with dark text; accent = wine/ember with subtle gold border; ghost = transparent with `--line` border; danger = red border and text. Hover: surface/border change in 140 ms; active: `translateY(1px)`.
- **Inputs**: `--surface-2` background, `--line` border, 8 radius, ember border focus and translucent 2 px `outline`. No shadows.
- **Labels**: rectangular with 4 radius, mono 9.5 px uppercase; gold only for platinums/100%.
- **Tables**: sticky mono header with bottom border; rows with 1 px separators; hover `--surface-2`; numbers right-aligned and in tabular mono/Bricolage.
- **Game rows**: 2:3 cover, mono index, Instrument Sans 600 name, 11.5 px meta, 2 px bar, figure on the right.
- **Modal**: `--surface` surface, `--line-2` border, 14 radius, no heavy blur; header with mono kicker; 32 px square close button.
- **Empty states**: Bricolage Grotesque 15 px title, muted 12 px text, text action; no illustrations or giant circles.
- **Loading**: 1.5 px ember spinner + softly blinking mono label.

## 6. Motion and interaction

- Durations: 120–180 ms for hover/focus; 280–420 ms for page entry; 600–900 ms for art (Almost 100% crossfade).
- Curves: `cubic-bezier(.2,.7,.2,1)` (smooth easing) for everything.
- Page entry: `fade + translateY(6px)` on the `.page` container when changing routes.
- Rows: hover lights up the surface and the cover lifts 2 px (`translateY(-2px)`) in 180 ms.
- Bars: grow with `scaleX/scaleY` on mount (stagger by index with `--i`).
- Almost 100%: preloaded layers with a 0.9 s crossfade + 11 s Ken Burns; respects `prefers-reduced-motion`.
- Focus always visible (`:focus-visible` with ember border and 2 px halo).
- `/` shortcut focuses the global search; `Esc` clears/blurs it.

## 7. Voice and microcopy

- Direct Spanish, without decorative exclamation marks or emojis in the UI.
- Uppercase mono labels for sections and data; short sentences for descriptions.
- Errors in the product's first-person plural ("We couldn't…") and always with a next action.

## 8. Composition rules per screen

- **Home:** masthead → hero spread (giant figure + featured game with art) → split spread (Playtime | Achievements by year) → open ranking (Top games) + Almost 100% feature with art. Never 4 identical KPI cards.
- **Achievements:** masthead → ledger of 3 figures → Almost 100% (list) | My platinums (shelf) → Achievements by year (chart + milestone column) → table of games with achievements.
- **My games:** masthead → compact filter/sort bar → tabular index with covers and aligned columns.
- **Detail:** breadcrumbs → hero dossier with art + cover + progress → achievement plan (column) + achievements (list).
- **Friends:** masthead → ledger of 2 figures → tabular roster with search → spreadsheet-style comparison modal.
- **Settings:** masthead → numbered sections in two asymmetric columns (account, support, privacy, session) → editorial footer.
- **Login:** editorial poster on the left (headline, feature index, cover shelf) + sign-in panel on the right.
