# UI shell and shared components

The app's look follows HeavyJob: blue and gray, square corners, compact 11–12px type on desktop. On phones (below 768px) the layout and 44px tap targets stay as they were.

## Theme

All colors, type sizes, radii and density values are CSS custom properties in `src/tokens.css`. Change the theme there. `styles.css` maps the older names (`--brand`, `--bg`, `--panel`) onto the tokens.

The desktop root font size is 12px, so rem-based spacing shrinks with it. Phones keep 16px.

## Shell (`src/components/hj/AppShell.jsx`)

- White top bar with the Allen logo, a help `?` button, and a purple initials avatar. The avatar menu shows the user's name, role and a Sign out button.
- Desktop: a fixed light-gray left sidebar with groups you can expand. The `«` handle at the bottom collapses it, and the choice is saved in localStorage.
- Phone: the same one-tap tab strip under the top bar as before.
- The breadcrumb is built from the URL by `locate()` in `src/lib/nav.js`. Pages don't render their own.

To add a page, add a route in `App.jsx` and a leaf in `buildNav()` in `src/lib/nav.js`. The leaf's `role` is `all`, `office` or `admin`. Query-string leaves such as `/reports?r=history` and `/admin?tab=employee` match on the parameter.

## Components (`src/components/hj/`)

| Component | Use |
|---|---|
| `Breadcrumb` | `trail={['Setup','Employees']} icon="setup"` |
| `Spinner`, `NothingToDisplay`, `NoData` | Loading and empty states |
| `AddButton`, `ImportButton`, `LinkButton`, `RejectButton`, `ReviseButton`, `RunButton` | The button types |
| `FilterPanel` | Slide-out filters behind the orange funnel handle. Section types: `date` (presets + from/to), `radio` (with optional `renderCustom`), `checks`, `custom`. Apply calls `onApply(values)`. `variant="report"` gives an orange outline. `presetRange()` works out the date presets. |
| `FilterStrip` | `cells=[{ key, label, value, icon, onClick }]` |
| `DataGrid` | Sortable headers, header bands (`column.band`), a per-column `Filter…` row, Show/Hide Columns, Clear Filters, totals (`column.total`, `totalsToggle`), CSV export (`exportName`), DataTables paging (`paging={{ pageSize }}`), and a magnifier Details column (`onDetails`). Add `rowClassName={(r) => 'equipment'}` for tan equipment rows. |
| `SetupList` | Setup list wrapper: `+ Add X`, `Import X`, orange Show ACTIVE select, and a DataGrid. Used by every Setup table and rate table. |
| `ReportSheet`, `ReportTemplateBar` | White paper sheet with a purple Print button, plus the template select and star/globe/gear icon buttons. The Reports page uses both. |

## Tests

`npm test` runs the sync tests (`node --test`) and the component tests (`vitest`, jsdom). The component tests are under `src/components/hj/__tests__/` and in `src/lib/nav.test.js`.
