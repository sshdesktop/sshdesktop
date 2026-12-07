import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const tempOutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshdesktop-editor-test-'));
const langsOut = path.join(tempOutDir, 'languages.mjs');
const suggestionsOut = path.join(tempOutDir, 'editor-suggestions.mjs');

await Promise.all([
  build({
    entryPoints: [path.resolve('src/apps/editor/languages.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: langsOut,
  }),
  build({
    entryPoints: [path.resolve('src/apps/editor/editor-suggestions.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    outfile: suggestionsOut,
  }),
]);

const langs = await import(pathToFileURL(langsOut).href);
const suggestions = await import(pathToFileURL(suggestionsOut).href);

test('ALL_LANGUAGES has unique IDs, distinct TOML/INI/systemd/nginx/dotenv detection, and Systems coverage', () => {
  const ids = langs.ALL_LANGUAGES.map((l) => l.id);
  const uniqueIds = new Set(ids);
  assert.equal(uniqueIds.size, ids.length, 'Every language entry must have a unique ID');

  assert.equal(langs.detectLanguage('Cargo.toml'), 'toml');
  assert.equal(langs.detectLanguage('pyproject.toml'), 'toml');
  assert.equal(langs.detectLanguage('/etc/nginx/nginx.conf'), 'nginx');
  assert.equal(langs.detectLanguage('/etc/nginx/sites-enabled/app.conf'), 'nginx');
  assert.equal(langs.detectLanguage('/etc/systemd/system/worker.service'), 'systemd');
  assert.equal(langs.detectLanguage('.env.production'), 'dotenv');
  assert.equal(langs.detectLanguage('config.ini'), 'ini');
  assert.equal(langs.detectLanguage('Dockerfile.prod'), 'dockerfile');
  assert.equal(langs.detectLanguage('main.rs'), 'rust');

  assert.ok(langs.ALL_LANGUAGES.some((l) => l.category === 'Systems'));
});

test('getLanguageSpec provides keywords/builtins/snippets for every language in ALL_LANGUAGES', () => {
  for (const lang of langs.ALL_LANGUAGES) {
    const spec = suggestions.getLanguageSpec(lang.id);
    const total = spec.keywords.length + spec.builtins.length + spec.snippets.length;
    assert.ok(total > 0, `Expected suggestions spec for language '${lang.id}' to be non-empty`);
  }

  const pgsqlSpec = suggestions.getLanguageSpec('pgsql');
  assert.ok(pgsqlSpec.keywords.includes('SELECT'), 'pgsql should inherit SQL keywords');
  assert.ok(pgsqlSpec.keywords.includes('RETURNING'), 'pgsql should include Postgres extensions');
});

test('extractBufferSymbols, extractDocumentOutline, validateStructuredDocument, and parseEditorConfigForFile behave accurately', () => {
  const pyCode = [
    'def connect_remote(host):',
    '    remote_timeout = 30',
    '    return host',
    'class TunnelManager:',
    '    pass',
  ].join('\n');

  const syms = suggestions.extractBufferSymbols(pyCode);
  assert.ok(syms.includes('connect_remote'));
  assert.ok(syms.includes('remote_timeout'));
  assert.ok(syms.includes('TunnelManager'));

  const outline = suggestions.extractDocumentOutline(pyCode, 'python');
  assert.deepEqual(
    outline.map((o) => ({ name: o.name, kind: o.kind, line: o.line })),
    [
      { name: 'connect_remote', kind: 'function', line: 1 },
      { name: 'TunnelManager', kind: 'class', line: 4 },
    ]
  );

  assert.equal(suggestions.detectLineEnding('a\nb'), 'LF');
  assert.equal(suggestions.detectLineEnding('a\r\nb'), 'CRLF');

  assert.equal(suggestions.validateStructuredDocument('json', '{"ok": true}').valid, true);
  assert.equal(suggestions.validateStructuredDocument('json', '{"bad": }').valid, false);
  assert.equal(suggestions.validateStructuredDocument('yaml', '\tbad: indent').valid, false);
  assert.equal(suggestions.validateStructuredDocument('nginx', 'server {\n  listen 80;\n').valid, false);
  assert.equal(suggestions.validateStructuredDocument('toml', '[unclosed').valid, false);

  const ec = `
root = true
[*.py]
indent_style = space
indent_size = 4
trim_trailing_whitespace = true
`;
  const rules = suggestions.parseEditorConfigForFile(ec, 'app.py');
  assert.equal(rules.indentStyle, 'space');
  assert.equal(rules.indentSize, 4);
  assert.equal(rules.trimTrailingWhitespace, true);
});

test('registerAllLanguageProviders registers all languages once and respects suggestions toggle & comment suppression', () => {
  const providers = new Map();
  const hoverProviders = new Map();
  const registeredCustom = [];
  let enabled = true;

  const mockMonaco = {
    Range: class {
      constructor(sL, sC, eL, eC) {
        this.sL = sL;
        this.sC = sC;
        this.eL = eL;
        this.eC = eC;
      }
    },
    languages: {
      CompletionItemKind: { Snippet: 27, Function: 1, Keyword: 17, Variable: 4 },
      CompletionItemInsertTextRule: { InsertAsSnippet: 4 },
      getLanguages: () => [{ id: 'python' }, { id: 'rust' }, { id: 'shell' }, { id: 'typescript' }],
      register: (def) => registeredCustom.push(def.id),
      setMonarchTokensProvider: () => {},
      setLanguageConfiguration: () => {},
      registerCompletionItemProvider: (id, impl) => providers.set(id, impl),
      registerHoverProvider: (id, impl) => hoverProviders.set(id, impl),
    },
  };

  suggestions.registerAllLanguageProviders(mockMonaco, {
    isSuggestionsEnabled: () => enabled,
    getOpenDocuments: () => [{ language: 'python', content: 'shared_helper = 1', remotePath: '/app/util.py' }],
  });

  // Calling a second time must be idempotent
  suggestions.registerAllLanguageProviders(mockMonaco, { isSuggestionsEnabled: () => enabled });

  assert.ok(registeredCustom.includes('toml'));
  assert.ok(registeredCustom.includes('nginx'));
  assert.ok(registeredCustom.includes('systemd'));
  assert.ok(registeredCustom.includes('dotenv'));

  const uniqueCount = new Set(langs.ALL_LANGUAGES.map((l) => l.id)).size;
  assert.equal(providers.size, uniqueCount, 'Every language ID must have a registered completion provider');

  const model = {
    getLineContent: (ln) => (ln === 1 ? 'de' : '# python comment'),
    getWordUntilPosition: () => ({ startColumn: 1, endColumn: 3, word: 'de' }),
    getWordAtPosition: () => ({ word: 'println!', startColumn: 1, endColumn: 9 }),
    getValue: () => 'custom_var = 42\n',
  };

  const pyRes = providers.get('python').provideCompletionItems(model, { lineNumber: 1, column: 3 });
  const labels = pyRes.suggestions.map((s) => s.label);
  assert.ok(labels.includes('def'));
  assert.ok(labels.includes('custom_var'));
  assert.ok(labels.includes('shared_helper'));

  // Comment line suppresses normal suggestions
  const commentRes = providers.get('python').provideCompletionItems(model, { lineNumber: 2, column: 10 });
  assert.equal(commentRes.suggestions.length, 0);

  // Disabled toggle returns empty
  enabled = false;
  const disabledRes = providers.get('python').provideCompletionItems(model, { lineNumber: 1, column: 3 });
  assert.equal(disabledRes.suggestions.length, 0);

  // Hover docs work for non-worker languages
  assert.ok(hoverProviders.has('rust'));
  const hover = hoverProviders.get('rust').provideHover(model, { lineNumber: 1, column: 2 });
  assert.ok(hover && hover.contents.length >= 2);
});

test('CodeEditor keyboard, popup modals, and z-index contracts prevent Enter hijack and blocked buttons', () => {
  const desktopSrc = fs.readFileSync(path.resolve('src/shell/Desktop.tsx'), 'utf8');
  const modalSrc = fs.readFileSync(path.resolve('src/components/PortalModal.tsx'), 'utf8');
  const ctxMenuSrc = fs.readFileSync(path.resolve('src/components/PortalContextMenu.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  const editorSrc = fs.readFileSync(path.resolve('src/apps/editor/CodeEditor.tsx'), 'utf8');

  // 1. Desktop capture listener ignores Enter/Arrows/Delete when interacting inside windows, modals, or editors
  assert.match(desktopSrc, /isInsideWindowOrModal/);
  assert.match(desktopSrc, /if\s*\(\s*!isDesktopSurfaceFocused\s*\)\s*\{\s*return;\s*\}/);

  // 2. PortalModal prevents Rnd drag/re-render click loss & layers above fullscreen windows
  assert.match(modalSrc, /mouseDownOnBackdropRef/);
  assert.match(modalSrc, /data-no-drag="true"/);
  assert.match(modalSrc, /1000040/);
  assert.match(ctxMenuSrc, /1000050/);

  // 3. App.tsx allows Ctrl+P Quick Open inside CodeEditor
  assert.match(appSrc, /target\?\.closest\('\.code-editor, \.monaco-editor'\)/);

  // 4. CodeEditor uses form submit + modalSubmitting + useWindowContext focus guard + .code-editor class
  assert.match(editorSrc, /className=\{`code-editor /);
  assert.match(editorSrc, /useWindowContext/);
  assert.match(editorSrc, /handleConfirmCreate\(\)/);
  assert.match(editorSrc, /handleConfirmDelete\(\)/);
  assert.match(editorSrc, /modalSubmitting/);

  // 5. Tab bar keeps OpenEditorsMenu & icon-only controls pinned even with many open tabs
  assert.match(editorSrc, /overflow-hidden min-w-0 gap-1\.5/);
  assert.match(editorSrc, /overflow-x-auto scrollbar-none flex-1 min-w-0/);
  assert.match(editorSrc, /<OpenEditorsMenu/);
  assert.match(editorSrc, /Open Editors \(\{files\.length\}\)/);

  // 6. Monaco suggest widget floats in document.body portal to avoid clipping on top lines
  assert.match(editorSrc, /fixedOverflowWidgets:\s*true/);
  assert.match(editorSrc, /overflowWidgetsDomNode/);

  // 7. Subtree reload falls back to full refresh when parent wasn't mounted yet, modals close before post-refresh,
  // and runWithSudoRetry returns boolean so Tauri Ok(()) null never aborts modal close
  assert.match(editorSrc, /if\s*\(\s*!matchedTarget\s*\)\s*\{\s*await refreshProjectTree\(undefined,\s*normTarget\)/);
  assert.match(editorSrc, /Post-create refresh\/open warning/);
  assert.match(editorSrc, /runWithSudoRetry = useCallback\(async \(actionName: string, op: \(\) => Promise<unknown>\): Promise<boolean>/);
  assert.match(editorSrc, /if \(!ok\) return;/);

  // 8. Auto-save preserves concurrent edits, retries via pendingAutoSaveRef, uses unmount-only cleanup,
  // and uses uncontrolled defaultValue + memoized options so Monaco cursor never jumps while typing
  assert.match(editorSrc, /pendingAutoSaveRef/);
  assert.match(editorSrc, /unchangedSinceSaveStart/);
  assert.match(editorSrc, /defaultValue=\{activeFile\.content \|\| ''\}/);
  assert.match(editorSrc, /options=\{primaryEditorOptions\}/);
});

test('qualified member/macro/decorator suggestions resolve full token range without duplication', () => {
  assert.equal(suggestions.extractQualifiedPrefix('  console.lo', 13), 'console.lo');
  assert.equal(suggestions.extractQualifiedPrefix('  @dat', 7), '@dat');
  assert.equal(suggestions.extractQualifiedPrefix('std::co', 8), 'std::co');

  const res = suggestions.computeCompletionRangeAndFilter(
    'console.log',
    '  console.lo',
    { lineNumber: 3, column: 13 },
    { word: 'lo', startColumn: 11, endColumn: 13 }
  );
  assert.deepEqual(res.range, {
    startLineNumber: 3,
    endLineNumber: 3,
    startColumn: 3,
    endColumn: 13,
  });
  assert.equal(res.filterText, 'console.log');

  const cppRes = suggestions.computeCompletionRangeAndFilter(
    'std::cout',
    '  std::co',
    { lineNumber: 3, column: 10 },
    { word: 'co', startColumn: 8, endColumn: 10 }
  );
  assert.deepEqual(cppRes.range, {
    startLineNumber: 3,
    endLineNumber: 3,
    startColumn: 3,
    endColumn: 10,
  });
  assert.equal(cppRes.filterText, 'std::cout');
});
