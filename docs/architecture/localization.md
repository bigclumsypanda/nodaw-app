# Localization

This is the one localization path for every UI task. Do not invent your own translation loading, key layouts or persistence in feature code.

## English resources and missing keys

- Localization is EN-only with the i18n infrastructure kept for future locales (`src/Views/Translations/Locales`).
- Missing keys are caught globally: `tests/Support/MissingTranslationGuard.ts` fails any test that renders a key the English resources lack, so every component test is also localization coverage; `pnpm check:i18n` runs just `tests/Views/Translations`.

## Namespaces

Resources live per language in `src/Views/Translations/Locales/en/<namespace>.json`. English is the only shipped language; adding a locale means adding a directory mirroring `en/` and exporting it from `Locales/index.ts`. Namespaces follow the product surface:

| Namespace     | Content                                                                   |
| ------------- | ------------------------------------------------------------------------- |
| `app`         | Application shell: name, navigation, shell labels (default namespace)     |
| `common`      | Shared strings reused across surfaces: generic actions, plural references |
| `startup`     | Startup gate states                                                       |
| `error`       | Global error boundary                                                     |
| `settings`    | Settings: appearance, AI providers, models, form errors                   |
| `home`        | Start screen: search, recents, projects, new-project notices              |
| `project`     | Project screen and project settings                                       |
| `editor`      | Work area: toolbar, panels, inspector, export, chat                       |
| `content`     | Content packs, your own libraries and the Studio setup                    |
| `plugins`     | Plugins page, plugin sounds, editors and the amp and cabinet library      |
| `instruments` | Instruments, families and track roles                                     |
| `onboarding`  | The welcome tour                                                          |
| `chat`        | (future) standalone chat surface                                          |

Chat strings live under `editor:chat.*`; a dedicated `chat` namespace only lands with a standalone chat surface. Adding a namespace means adding the same file to `en/` (and every future locale directory), exporting it from the language `index.ts` and running the coverage test.

## Keys

- `defaultNS` is `app`; unprefixed keys resolve there (`t("name")`).
- Every other namespace uses the explicit prefix: `t("settings:title")`, `t("common:count.layers", { count: n })`.
- Nest keys by sub-surface (`settings:theme.options.system`); never flat camelCase blobs.

## Interpolation, plurals, dates and shortcuts

- Use `{{variable}}` interpolation and plural-aware phrasing; never build sentences by concatenation, which breaks word order in other locales.

  ```ts
  t("app:shell.version", { version: "0.1.0" }); // "Version 0.1.0"
  ```

- Plurals use i18next suffix rules: English needs `_one`/`_other` (future locales add their own CLDR categories). Always pass `count`; never format numbers into strings yourself.

  ```ts
  t("common:count.layers", { count: 1 }); // "1 layer"
  t("common:count.layers", { count: 2 }); // "2 layers"
  ```

- i18next does not format dates: use `DateTimeFormatter` (`formatDate`, `formatTime`, `formatDateTime`) with the current language and pass the result into interpolation.

  ```ts
  t("editor:meta.modifiedAt", {
    when: DateTimeFormatter.formatDate(document.modifiedAt, language),
  });
  ```

- Never hard-code "Ctrl"/"⌘" in translated strings; use `ShortcutFormatter`:

  ```tsx
  <span>
    {t("editor:actions.save")} <kbd>{ShortcutFormatter.label("S")}</kbd>
  </span>
  ```

## Terminology

Reuse the canonical English terms instead of inventing synonyms: Project (a `.nodaw` file), Song, Section, Track, Clip, Sound, Effect, Macro, Content pack, Plugin, Provider, Model, Attachment, Export, Undo / Redo.

## Errors at the boundary

- Domain, provider and native code return **stable codes and data**, never English-only sentences meant for the user. The UI boundary maps each code to a localized string (for example `DocumentStoreError.kind`).
- Raw provider or OS detail may stay technical and is surfaced through the redacted diagnostics area or the console; visible explanations are always localized.
- User-created names (projects, songs, tracks, files, provider profile names, model ids) are data and are **never translated**. Chat tool activity labels are composed from the stable tool name (`editor:chat.tools.<name>`) plus structured object names (`affectedIds`), so tool verbs never mix with untouched object names.

## Missing keys in dev and production

- A key missing from all locales renders the key string, never an empty string. Dev and test builds enable `appendNamespaceToMissingKey`, so the fallback is the full `namespace:key`, and install `missingKeyHandler` (with `saveMissing` on, since i18next only calls the handler in that mode), which logs `[nodaw:i18n] missing translation key ...`.
- Production keeps `saveMissing` off and never generates keys at runtime; the test suite fails any test that renders a key the `en` resources lack, so internal key ids cannot reach production silently.

## First start and switching

- First start: `LanguageDetector.detectInitial(navigator.language)` resolves the initial locale; it is used only until the user makes an explicit choice.
- Explicit choices persist through `PreferencesService` (`locale`); on the next start `InitialPreferencesLoader.load` restores them before the first render.
- `I18nInitializer.apply()` switches the singleton and mirrors `document.lang`.
