/**
 * Universal All-Language IntelliSense, Snippets, Hover Docs, Custom Monarch Syntaxes,
 * Outline Extraction, Structured Config Validation, and .editorconfig Parsing.
 */
import { ALL_LANGUAGES, getLanguageCommentPrefix } from './languages';

export interface SnippetSpec {
  label: string;
  insertText: string;
  detail: string;
  documentation?: string;
}

export interface LanguageIntelligenceSpec {
  extends?: string;
  keywords: string[];
  builtins: string[];
  snippets: SnippetSpec[];
  docs?: Record<string, string>;
}

export interface OutlineSymbol {
  name: string;
  kind: 'function' | 'class' | 'section' | 'heading' | 'variable';
  line: number;
}

export interface ValidationIssue {
  line: number;
  message: string;
  severity: 'error' | 'warning';
}

export interface EditorConfigRules {
  indentSize?: number;
  indentStyle?: 'space' | 'tab';
  trimTrailingWhitespace?: boolean;
  insertFinalNewline?: boolean;
}

export interface OpenDocumentContext {
  language: string;
  content: string;
  remotePath: string;
}

// ─── Language Intelligence Specs (Covers Every Language in ALL_LANGUAGES) ─────
const RAW_SPECS: Record<string, LanguageIntelligenceSpec> = {
  javascript: {
    keywords: [
      'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger',
      'default', 'delete', 'do', 'else', 'export', 'extends', 'false', 'finally', 'for',
      'from', 'function', 'if', 'import', 'in', 'instanceof', 'let', 'new', 'null', 'of',
      'return', 'static', 'super', 'switch', 'this', 'throw', 'true', 'try', 'typeof',
      'undefined', 'var', 'void', 'while', 'with', 'yield',
    ],
    builtins: [
      'console.log', 'console.error', 'console.warn', 'JSON.parse', 'JSON.stringify',
      'Object.keys', 'Object.values', 'Object.entries', 'Array.isArray', 'Array.from',
      'Promise.all', 'Promise.allSettled', 'fetch', 'setTimeout', 'setInterval',
      'clearTimeout', 'Map', 'Set', 'RegExp', 'Error', 'Intl', 'URL', 'URLSearchParams',
      'process.env', 'Buffer.from', 'structuredClone',
    ],
    snippets: [
      { label: 'fn', insertText: 'function ${1:name}(${2:params}) {\n\t${3}\n}', detail: 'Function declaration' },
      { label: 'afn', insertText: 'const ${1:name} = (${2:params}) => {\n\t${3}\n};', detail: 'Arrow function' },
      { label: 'asyncfn', insertText: 'async function ${1:name}(${2:params}) {\n\ttry {\n\t\t${3}\n\t} catch (err) {\n\t\tconsole.error(err);\n\t}\n}', detail: 'Async function with try/catch' },
      { label: 'trycatch', insertText: 'try {\n\t${1}\n} catch (${2:err}) {\n\t${3:console.error(err);}\n}', detail: 'Try / Catch block' },
      { label: 'imp', insertText: "import { ${2:name} } from '${1:module}';", detail: 'ES Module import' },
      { label: 'clg', insertText: 'console.log(${1:value});', detail: 'Console log' },
    ],
    docs: {
      'Promise.allSettled': 'Waits until all promises settle (fulfilled or rejected) and returns their outcome objects.',
      'structuredClone': 'Creates a deep clone of a given value using the structured clone algorithm.',
    },
  },
  typescript: {
    extends: 'javascript',
    keywords: [
      'abstract', 'as', 'asserts', 'declare', 'enum', 'implements', 'interface', 'is',
      'keyof', 'module', 'namespace', 'never', 'override', 'private', 'protected',
      'public', 'readonly', 'satisfies', 'type', 'unknown', 'infer',
    ],
    builtins: [
      'Partial', 'Required', 'Readonly', 'Record', 'Pick', 'Omit', 'Exclude', 'Extract',
      'ReturnType', 'Parameters', 'Awaited', 'NonNullable', 'React.FC', 'useState',
      'useEffect', 'useCallback', 'useMemo', 'useRef',
    ],
    snippets: [
      { label: 'iface', insertText: 'export interface ${1:Name} {\n\t${2:id}: ${3:string};\n}', detail: 'Exported TypeScript interface' },
      { label: 'type', insertText: 'export type ${1:Name} = ${2:string};', detail: 'Type alias' },
      { label: 'rfc', insertText: 'export function ${1:Component}(${2:props}: ${3:Props}) {\n\treturn (\n\t\t<div>${4}</div>\n\t);\n}', detail: 'React function component' },
    ],
    docs: {
      'satisfies': 'TypeScript 4.9+ operator that validates an expression matches a type without widening or losing inferred literal types.',
    },
  },
  python: {
    keywords: [
      'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break', 'class',
      'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for', 'from',
      'global', 'if', 'import', 'in', 'is', 'lambda', 'match', 'case', 'nonlocal', 'not',
      'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield',
    ],
    builtins: [
      'print', 'len', 'range', 'enumerate', 'zip', 'map', 'filter', 'sorted', 'reversed',
      'isinstance', 'issubclass', 'hasattr', 'getattr', 'setattr', 'dict', 'list', 'set',
      'tuple', 'str', 'int', 'float', 'bool', 'bytes', 'open', 'super', 'property',
      'staticmethod', 'classmethod', 'dataclass', 'Path', 'os.environ', 'sys.argv',
      'json.loads', 'json.dumps', 'logging.getLogger', 'asyncio.run', 'subprocess.run',
    ],
    snippets: [
      { label: 'def', insertText: 'def ${1:func_name}(${2:arg}: ${3:str}) -> ${4:None}:\n\t"""${5:Docstring.}"""\n\t${6:pass}', detail: 'Typed Python function' },
      { label: 'class', insertText: 'class ${1:ClassName}:\n\tdef __init__(self, ${2:value}) -> None:\n\t\tself.${2:value} = ${2:value}', detail: 'Python class with __init__' },
      { label: 'dataclass', insertText: '@dataclass\nclass ${1:Config}:\n\t${2:host}: str\n\t${3:port}: int = 22', detail: 'Dataclass template' },
      { label: 'ifmain', insertText: 'if __name__ == "__main__":\n\t${1:main()}', detail: 'Main entrypoint guard' },
      { label: 'withopen', insertText: 'with open(${1:"file.txt"}, "${2:r}", encoding="utf-8") as ${3:f}:\n\t${4:content = f.read()}', detail: 'Context-managed file read/write' },
      { label: 'tryexcept', insertText: 'try:\n\t${1}\nexcept ${2:Exception} as ${3:exc}:\n\t${4:raise}', detail: 'Try / Except block' },
    ],
    docs: {
      'asyncio.run': 'Runs a coroutine on a newly created event loop and closes it upon completion.',
      'subprocess.run': 'Runs a command described by args, waits for completion, and returns a CompletedProcess instance.',
    },
  },
  rust: {
    keywords: [
      'as', 'async', 'await', 'break', 'const', 'continue', 'crate', 'dyn', 'else',
      'enum', 'extern', 'false', 'fn', 'for', 'if', 'impl', 'in', 'let', 'loop', 'match',
      'mod', 'move', 'mut', 'pub', 'ref', 'return', 'self', 'Self', 'static', 'struct',
      'super', 'trait', 'true', 'type', 'unsafe', 'use', 'where', 'while',
    ],
    builtins: [
      'println!', 'eprintln!', 'format!', 'vec!', 'panic!', 'dbg!', 'todo!', 'assert!',
      'assert_eq!', 'Option', 'Some', 'None', 'Result', 'Ok', 'Err', 'Vec', 'String',
      'HashMap', 'HashSet', 'BTreeMap', 'Box', 'Arc', 'Mutex', 'RwLock', 'tokio::spawn',
      'serde::Serialize', 'serde::Deserialize', 'anyhow::Result', 'std::fs', 'std::path::PathBuf',
    ],
    snippets: [
      { label: 'fn', insertText: 'pub fn ${1:name}(${2:arg: &str}) -> Result<${3:()}, ${4:String}> {\n\t${5:Ok(())}\n}', detail: 'Rust function returning Result' },
      { label: 'struct', insertText: '#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]\npub struct ${1:Name} {\n\tpub ${2:field}: ${3:String},\n}', detail: 'Derived Rust struct' },
      { label: 'impl', insertText: 'impl ${1:Type} {\n\tpub fn new(${2}) -> Self {\n\t\tSelf { ${3} }\n\t}\n}', detail: 'Impl block with constructor' },
      { label: 'match', insertText: 'match ${1:expr} {\n\tOk(${2:val}) => ${3},\n\tErr(${4:err}) => ${5},\n}', detail: 'Result match arm' },
      { label: 'test', insertText: '#[cfg(test)]\nmod tests {\n\tuse super::*;\n\n\t#[test]\n\tfn ${1:it_works}() {\n\t\t${2:assert_eq!(2 + 2, 4);}\n\t}\n}', detail: 'Unit test module' },
    ],
    docs: {
      'println!': 'Prints to the standard output, with a newline.',
      'Result': 'Type used for returning and propagating errors: Ok(T) or Err(E).',
    },
  },
  go: {
    keywords: [
      'break', 'case', 'chan', 'const', 'continue', 'default', 'defer', 'else',
      'fallthrough', 'for', 'func', 'go', 'goto', 'if', 'import', 'interface', 'map',
      'package', 'range', 'return', 'select', 'struct', 'switch', 'type', 'var', 'nil',
      'true', 'false', 'iota',
    ],
    builtins: [
      'fmt.Println', 'fmt.Printf', 'fmt.Sprintf', 'fmt.Errorf', 'errors.New', 'errors.Is',
      'context.Background', 'context.WithTimeout', 'http.ListenAndServe', 'json.Marshal',
      'json.Unmarshal', 'log.Printf', 'os.Getenv', 'os.ReadFile', 'make', 'append', 'len',
      'cap', 'copy', 'close', 'panic', 'recover', 'sync.Mutex', 'sync.WaitGroup', 'time.Second',
    ],
    snippets: [
      { label: 'func', insertText: 'func ${1:Name}(${2:ctx context.Context}) error {\n\t${3:return nil}\n}', detail: 'Go function' },
      { label: 'iferr', insertText: 'if err != nil {\n\treturn ${1:err}\n}', detail: 'Idiomatic error return' },
      { label: 'struct', insertText: 'type ${1:Name} struct {\n\t${2:ID} string `json:"${3:id}"`\n}', detail: 'Go struct with JSON tag' },
      { label: 'main', insertText: 'package main\n\nimport "fmt"\n\nfunc main() {\n\t${1:fmt.Println("ready")}\n}', detail: 'Go main package' },
    ],
  },
  c: {
    keywords: [
      'auto', 'break', 'case', 'char', 'const', 'continue', 'default', 'do', 'double',
      'else', 'enum', 'extern', 'float', 'for', 'goto', 'if', 'inline', 'int', 'long',
      'register', 'restrict', 'return', 'short', 'signed', 'sizeof', 'static', 'struct',
      'switch', 'typedef', 'union', 'unsigned', 'void', 'volatile', 'while', 'NULL',
      'true', 'false', '#include', '#define', '#ifdef', '#ifndef', '#endif',
    ],
    builtins: [
      'printf', 'fprintf', 'snprintf', 'malloc', 'calloc', 'realloc', 'free', 'memcpy',
      'memset', 'strlen', 'strcmp', 'strncmp', 'fopen', 'fclose', 'fread', 'fwrite',
      'size_t', 'uint8_t', 'uint32_t', 'uint64_t', 'int32_t', 'int64_t', 'pthread_create',
    ],
    snippets: [
      { label: 'main', insertText: '#include <stdio.h>\n\nint main(int argc, char *argv[]) {\n\t${1:return 0;}\n}', detail: 'C main entrypoint' },
      { label: 'struct', insertText: 'typedef struct {\n\t${1:int id;}\n} ${2:Name_t};', detail: 'Typedef struct' },
      { label: 'guard', insertText: '#ifndef ${1:HEADER_H}\n#define ${1:HEADER_H}\n\n${2}\n\n#endif // ${1:HEADER_H}', detail: 'Header include guard' },
    ],
  },
  cpp: {
    extends: 'c',
    keywords: [
      'alignas', 'alignof', 'class', 'constexpr', 'consteval', 'decltype', 'delete',
      'explicit', 'export', 'final', 'friend', 'mutable', 'namespace', 'new', 'noexcept',
      'nullptr', 'operator', 'override', 'private', 'protected', 'public', 'template',
      'this', 'throw', 'try', 'catch', 'typename', 'using', 'virtual',
    ],
    builtins: [
      'std::cout', 'std::cerr', 'std::string', 'std::string_view', 'std::vector',
      'std::unordered_map', 'std::map', 'std::optional', 'std::unique_ptr',
      'std::shared_ptr', 'std::make_unique', 'std::make_shared', 'std::move', 'std::sort',
    ],
    snippets: [
      { label: 'class', insertText: 'class ${1:ClassName} {\npublic:\n\t${1:ClassName}() = default;\n\tvirtual ~${1:ClassName}() = default;\n\nprivate:\n\t${2}\n};', detail: 'C++ class' },
      { label: 'ns', insertText: 'namespace ${1:app} {\n\t${2}\n} // namespace ${1:app}', detail: 'C++ namespace' },
    ],
  },
  csharp: {
    keywords: [
      'abstract', 'as', 'async', 'await', 'base', 'bool', 'break', 'byte', 'case',
      'catch', 'char', 'class', 'const', 'continue', 'decimal', 'default', 'delegate',
      'do', 'double', 'else', 'enum', 'event', 'explicit', 'false', 'finally', 'float',
      'for', 'foreach', 'get', 'if', 'implicit', 'in', 'init', 'int', 'interface',
      'internal', 'is', 'lock', 'long', 'namespace', 'new', 'null', 'object', 'out',
      'override', 'params', 'private', 'protected', 'public', 'readonly', 'record',
      'ref', 'required', 'return', 'sealed', 'set', 'static', 'string', 'struct',
      'switch', 'this', 'throw', 'true', 'try', 'typeof', 'using', 'var', 'virtual',
      'void', 'while',
    ],
    builtins: [
      'Console.WriteLine', 'Task', 'Task.WhenAll', 'List', 'Dictionary', 'IEnumerable',
      'CancellationToken', 'ArgumentNullException', 'StringBuilder', 'JsonSerializer',
    ],
    snippets: [
      { label: 'prop', insertText: 'public ${1:string} ${2:Name} { get; set; } = ${3:string.Empty};', detail: 'Auto-property' },
      { label: 'record', insertText: 'public sealed record ${1:Item}(${2:string Id, string Name});', detail: 'C# record' },
      { label: 'asyncm', insertText: 'public async Task<${1:bool}> ${2:ExecuteAsync}(CancellationToken ct = default)\n{\n\t${3:return true;}\n}', detail: 'Async Task method' },
    ],
  },
  java: {
    keywords: [
      'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class',
      'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'false', 'final',
      'finally', 'float', 'for', 'if', 'implements', 'import', 'instanceof', 'int',
      'interface', 'long', 'native', 'new', 'null', 'package', 'private', 'protected',
      'public', 'record', 'return', 'sealed', 'short', 'static', 'super', 'switch',
      'synchronized', 'this', 'throw', 'throws', 'transient', 'true', 'try', 'var',
      'void', 'volatile', 'while',
    ],
    builtins: [
      'System.out.println', 'String', 'List', 'ArrayList', 'Map', 'HashMap', 'Set',
      'Optional', 'CompletableFuture', 'Stream', 'Objects.requireNonNull', 'Override',
    ],
    snippets: [
      { label: 'psvm', insertText: 'public static void main(String[] args) {\n\t${1:System.out.println("Ready");}\n}', detail: 'Main method' },
      { label: 'class', insertText: 'public class ${1:Main} {\n\t${2}\n}', detail: 'Public class' },
      { label: 'sout', insertText: 'System.out.println(${1:message});', detail: 'Print to stdout' },
    ],
  },
  shell: {
    keywords: [
      'if', 'then', 'else', 'elif', 'fi', 'case', 'esac', 'for', 'select', 'while',
      'until', 'do', 'done', 'in', 'function', 'time', 'coproc', 'local', 'export',
      'readonly', 'declare', 'typeset', 'unset', 'return', 'exit', 'break', 'continue',
      'trap', 'source', 'set', 'shift', 'exec', 'eval',
    ],
    builtins: [
      'set -euo pipefail', 'echo', 'printf', 'grep', 'awk', 'sed', 'find', 'xargs',
      'curl', 'wget', 'systemctl', 'journalctl', 'docker', 'git', 'chmod', 'chown',
      'mkdir -p', 'rm -rf', 'cat', 'tail -f', 'head', 'sort', 'uniq', 'jq', 'ssh',
      'rsync', 'tar', 'mktemp', 'read -r', 'command -v',
    ],
    snippets: [
      { label: 'shebang', insertText: '#!/usr/bin/env bash\nset -euo pipefail\n\n${1}', detail: 'Safe Bash script header' },
      { label: 'iffile', insertText: 'if [[ -f "${1:/path/to/file}" ]]; then\n\t${2}\nfi', detail: 'Check if file exists' },
      { label: 'ifcmd', insertText: 'if command -v ${1:docker} >/dev/null 2>&1; then\n\t${2}\nfi', detail: 'Check command availability' },
      { label: 'forline', insertText: 'while IFS= read -r ${1:line}; do\n\techo "$${1:line}"\ndone < "${2:input.txt}"', detail: 'Safe line-by-line file loop' },
      { label: 'trapcleanup', insertText: 'tmp="$(mktemp)"\ntrap \'rm -f "$tmp"\' EXIT\n${1}', detail: 'Safe mktemp with EXIT trap' },
    ],
    docs: {
      'set -euo pipefail': 'Exit immediately on error (-e), treat unset variables as errors (-u), and fail pipelines on the first non-zero command.',
      'systemctl': 'Control the systemd system and service manager (status, restart, enable, daemon-reload).',
    },
  },
  powershell: {
    keywords: [
      'begin', 'break', 'catch', 'class', 'continue', 'data', 'define', 'do', 'dynamicparam',
      'else', 'elseif', 'end', 'enum', 'exit', 'filter', 'finally', 'for', 'foreach',
      'from', 'function', 'if', 'in', 'param', 'process', 'return', 'switch', 'throw',
      'trap', 'try', 'until', 'using', 'while', '$true', '$false', '$null',
    ],
    builtins: [
      'Write-Host', 'Write-Output', 'Write-Error', 'Get-ChildItem', 'Get-Content',
      'Set-Content', 'Select-String', 'Where-Object', 'ForEach-Object', 'Invoke-RestMethod',
      'Invoke-WebRequest', 'Test-Path', 'New-Item', 'Join-Path', 'Get-Service', 'Restart-Service',
    ],
    snippets: [
      { label: 'fn', insertText: 'function ${1:Invoke-Task} {\n\t[CmdletBinding()]\n\tparam(\n\t\t[Parameter(Mandatory)]\n\t\t[string]$${2:Target}\n\t)\n\t${3}\n}', detail: 'Advanced PowerShell function' },
      { label: 'trycatch', insertText: 'try {\n\t${1}\n} catch {\n\tWrite-Error $_\n}', detail: 'PowerShell try/catch' },
    ],
  },
  bat: {
    keywords: ['@echo', 'off', 'on', 'set', 'setlocal', 'endlocal', 'if', 'else', 'exist', 'defined', 'for', 'in', 'do', 'goto', 'call', 'exit', 'pause', 'rem', 'echo'],
    builtins: ['dir', 'copy', 'xcopy', 'robocopy', 'mkdir', 'rmdir', 'del', 'type', 'findstr', 'where', '%ERRORLEVEL%', '%~dp0'],
    snippets: [
      { label: 'header', insertText: '@echo off\nsetlocal enabledelayedexpansion\n${1}\nendlocal', detail: 'Batch script header' },
    ],
  },
  sql: {
    keywords: [
      'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
      'CREATE', 'ALTER', 'DROP', 'TABLE', 'INDEX', 'VIEW', 'JOIN', 'INNER', 'LEFT',
      'RIGHT', 'FULL', 'OUTER', 'ON', 'AS', 'GROUP', 'BY', 'HAVING', 'ORDER', 'ASC',
      'DESC', 'LIMIT', 'OFFSET', 'DISTINCT', 'UNION', 'ALL', 'EXISTS', 'CASE', 'WHEN',
      'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT', 'NULL', 'IS', 'PRIMARY', 'KEY',
      'FOREIGN', 'REFERENCES', 'CONSTRAINT', 'BEGIN', 'COMMIT', 'ROLLBACK', 'WITH',
    ],
    builtins: [
      'COUNT(*)', 'SUM', 'AVG', 'MIN', 'MAX', 'COALESCE', 'NULLIF', 'CAST', 'LOWER',
      'UPPER', 'TRIM', 'SUBSTRING', 'NOW()', 'CURRENT_TIMESTAMP', 'ROW_NUMBER()',
      'RANK()', 'OVER', 'PARTITION BY',
    ],
    snippets: [
      { label: 'sel', insertText: 'SELECT ${1:*}\nFROM ${2:table_name}\nWHERE ${3:condition}\nLIMIT ${4:100};', detail: 'SELECT query template' },
      { label: 'cte', insertText: 'WITH ${1:cte_name} AS (\n\tSELECT ${2:*}\n\tFROM ${3:source_table}\n)\nSELECT *\nFROM ${1:cte_name};', detail: 'Common Table Expression (CTE)' },
      { label: 'createtable', insertText: 'CREATE TABLE IF NOT EXISTS ${1:table_name} (\n\tid BIGSERIAL PRIMARY KEY,\n\t${2:name} TEXT NOT NULL,\n\tcreated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()\n);', detail: 'Create table DDL' },
    ],
  },
  pgsql: {
    extends: 'sql',
    keywords: ['RETURNING', 'CONFLICT', 'DO NOTHING', 'DO UPDATE', 'ILIKE', 'JSONB', 'TIMESTAMPTZ', 'SERIAL', 'BIGSERIAL', 'UUID', 'EXPLAIN', 'ANALYZE', 'VACUUM'],
    builtins: ['gen_random_uuid()', 'jsonb_build_object', 'jsonb_agg', 'string_agg', 'date_trunc', 'pg_stat_activity', 'pg_size_pretty'],
    snippets: [
      { label: 'upsert', insertText: 'INSERT INTO ${1:table} (${2:id, val})\nVALUES (${3:$1, $2})\nON CONFLICT (${4:id}) DO UPDATE SET ${5:val = EXCLUDED.val}\nRETURNING *;', detail: 'PostgreSQL upsert with RETURNING' },
    ],
  },
  mysql: {
    extends: 'sql',
    keywords: ['AUTO_INCREMENT', 'ENGINE=InnoDB', 'CHARSET=utf8mb4', 'ON DUPLICATE KEY UPDATE', 'SHOW TABLES', 'DESCRIBE', 'EXPLAIN'],
    builtins: ['UUID()', 'JSON_OBJECT', 'JSON_EXTRACT', 'IFNULL', 'DATE_FORMAT', 'GROUP_CONCAT', 'LAST_INSERT_ID()'],
    snippets: [
      { label: 'upsert', insertText: 'INSERT INTO ${1:table} (${2:col1, col2})\nVALUES (${3:val1, val2})\nON DUPLICATE KEY UPDATE ${4:col2 = VALUES(col2)};', detail: 'MySQL ON DUPLICATE KEY UPDATE' },
    ],
  },
  dockerfile: {
    keywords: [
      'FROM', 'ARG', 'ENV', 'WORKDIR', 'COPY', 'ADD', 'RUN', 'EXPOSE', 'USER',
      'VOLUME', 'LABEL', 'HEALTHCHECK', 'ENTRYPOINT', 'CMD', 'SHELL', 'STOPSIGNAL', 'ONBUILD',
    ],
    builtins: [
      '--platform=', '--from=builder', '--chown=', '--no-cache', '--mount=type=cache',
      'alpine:latest', 'node:22-alpine', 'python:3.12-slim', 'rust:1.83-slim', 'debian:bookworm-slim',
    ],
    snippets: [
      { label: 'node-multi', insertText: 'FROM node:${1:22}-alpine AS builder\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nRUN npm run build\n\nFROM node:${1:22}-alpine AS runner\nWORKDIR /app\nUSER node\nCOPY --from=builder /app/dist ./dist\nEXPOSE ${2:3000}\nCMD ["node", "${3:dist/server.js}"]', detail: 'Multi-stage Node.js Dockerfile' },
      { label: 'healthcheck', insertText: 'HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \\\n\tCMD ${1:wget -qO- http://localhost:8080/health || exit 1}', detail: 'Container HEALTHCHECK directive' },
    ],
    docs: {
      'RUN': 'Executes commands in a new layer on top of the current image and commits the results.',
      'HEALTHCHECK': 'Tells Docker how to test a container to check that it is still working.',
    },
  },
  yaml: {
    keywords: ['true', 'false', 'null', 'services', 'image', 'ports', 'volumes', 'environment', 'depends_on', 'restart', 'networks', 'apiVersion', 'kind', 'metadata', 'spec', 'name', 'namespace', 'replicas', 'containers', 'env', 'resources', 'limits', 'requests'],
    builtins: ['unless-stopped', 'always', 'ClusterIP', 'NodePort', 'LoadBalancer', 'Deployment', 'Service', 'ConfigMap', 'Secret', 'Ingress', 'on:', 'jobs:', 'steps:', 'uses:', 'with:', 'run:'],
    snippets: [
      { label: 'compose', insertText: 'services:\n\t${1:app}:\n\t\timage: ${2:nginx:alpine}\n\t\trestart: unless-stopped\n\t\tports:\n\t\t\t- "${3:8080:80}"', detail: 'Docker Compose service block' },
      { label: 'k8s-deploy', insertText: 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n\tname: ${1:app}\nspec:\n\treplicas: ${2:2}\n\tselector:\n\t\tmatchLabels:\n\t\t\tapp: ${1:app}\n\ttemplate:\n\t\tmetadata:\n\t\t\tlabels:\n\t\t\t\tapp: ${1:app}\n\t\tspec:\n\t\t\tcontainers:\n\t\t\t\t- name: ${1:app}\n\t\t\t\t\timage: ${3:image:tag}\n\t\t\t\t\tports:\n\t\t\t\t\t\t- containerPort: ${4:8080}', detail: 'Kubernetes Deployment manifest' },
    ],
  },
  json: {
    keywords: ['true', 'false', 'null'],
    builtins: ['name', 'version', 'scripts', 'dependencies', 'devDependencies', 'compilerOptions'],
    snippets: [
      { label: 'kv', insertText: '"${1:key}": "${2:value}"', detail: 'JSON key-value pair' },
      { label: 'obj', insertText: '"${1:section}": {\n\t"${2:key}": ${3:true}\n}', detail: 'JSON nested object' },
    ],
  },
  ini: {
    keywords: ['true', 'false', 'yes', 'no', 'on', 'off', 'indent_style', 'indent_size', 'end_of_line', 'charset', 'trim_trailing_whitespace', 'insert_final_newline'],
    builtins: ['root = true', '[*]', '[user]', '[core]', '[remote "origin"]'],
    snippets: [
      { label: 'section', insertText: '[${1:section}]\n${2:key} = ${3:value}', detail: 'INI section header & key' },
      { label: 'editorconfig', insertText: 'root = true\n\n[*]\nindent_style = space\nindent_size = 2\nend_of_line = lf\ncharset = utf-8\ntrim_trailing_whitespace = true\ninsert_final_newline = true', detail: 'Standard .editorconfig file' },
    ],
  },
  toml: {
    keywords: ['true', 'false', 'name', 'version', 'edition', 'authors', 'description', 'license', 'dependencies', 'dev-dependencies', 'build-system', 'requires', 'project'],
    builtins: ['[package]', '[dependencies]', '[dev-dependencies]', '[profile.release]', '[project]', '[tool.pytest.ini_options]', 'workspace = true'],
    snippets: [
      { label: 'table', insertText: '[${1:section}]\n${2:key} = "${3:value}"', detail: 'TOML table section' },
      { label: 'cargo-pkg', insertText: '[package]\nname = "${1:app}"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n${2}', detail: 'Cargo.toml package section' },
    ],
  },
  dotenv: {
    keywords: ['NODE_ENV', 'PORT', 'HOST', 'DATABASE_URL', 'REDIS_URL', 'JWT_SECRET', 'LOG_LEVEL', 'API_KEY', 'TZ'],
    builtins: ['production', 'development', 'staging', 'debug', 'info', 'warn', 'error', 'localhost', '0.0.0.0'],
    snippets: [
      { label: 'envvar', insertText: '${1:APP_KEY}=${2:value}', detail: 'Environment variable entry' },
      { label: 'dburl', insertText: 'DATABASE_URL="postgresql://${1:user}:${2:password}@${3:localhost}:5432/${4:app_db}"', detail: 'PostgreSQL connection string' },
    ],
  },
  nginx: {
    keywords: [
      'http', 'server', 'location', 'upstream', 'events', 'listen', 'server_name', 'root',
      'index', 'proxy_pass', 'proxy_set_header', 'proxy_http_version', 'return', 'rewrite',
      'try_files', 'ssl_certificate', 'ssl_certificate_key', 'ssl_protocols', 'access_log',
      'error_log', 'gzip', 'client_max_body_size', 'add_header', 'include',
    ],
    builtins: [
      '$host', '$remote_addr', '$proxy_add_x_forwarded_for', '$scheme', '$request_uri',
      '$http_upgrade', '"upgrade"', 'TLSv1.2 TLSv1.3', '443 ssl http2', '80',
    ],
    snippets: [
      { label: 'reverse-proxy', insertText: 'server {\n\tlisten ${1:80};\n\tserver_name ${2:example.com};\n\n\tlocation / {\n\t\tproxy_pass http://${3:127.0.0.1:3000};\n\t\tproxy_http_version 1.1;\n\t\tproxy_set_header Host $host;\n\t\tproxy_set_header X-Real-IP $remote_addr;\n\t\tproxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;\n\t\tproxy_set_header X-Forwarded-Proto $scheme;\n\t}\n}', detail: 'Nginx reverse proxy server block' },
      { label: 'ws-proxy', insertText: 'proxy_set_header Upgrade $http_upgrade;\nproxy_set_header Connection "upgrade";', detail: 'WebSocket upgrade headers' },
    ],
    docs: {
      'proxy_pass': 'Sets the protocol and address of a proxied server to which a location maps.',
      'try_files': 'Checks the existence of files in the specified order and uses the first found file for request processing.',
    },
  },
  systemd: {
    keywords: [
      'Description', 'After', 'Requires', 'Wants', 'BindsTo', 'Type', 'User', 'Group',
      'WorkingDirectory', 'ExecStart', 'ExecStartPre', 'ExecReload', 'ExecStop', 'Restart',
      'RestartSec', 'Environment', 'EnvironmentFile', 'StandardOutput', 'StandardError',
      'LimitNOFILE', 'WantedBy', 'TimeoutStopSec', 'KillSignal',
    ],
    builtins: ['[Unit]', '[Service]', '[Install]', 'simple', 'forking', 'oneshot', 'notify', 'always', 'on-failure', 'network-online.target', 'multi-user.target', 'journal'],
    snippets: [
      { label: 'service', insertText: '[Unit]\nDescription=${1:My Enterprise Service}\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nType=${2:simple}\nUser=${3:www-data}\nWorkingDirectory=${4:/opt/app}\nExecStart=${5:/usr/bin/node server.js}\nRestart=on-failure\nRestartSec=5s\n\n[Install]\nWantedBy=multi-user.target', detail: 'Complete systemd .service unit' },
    ],
    docs: {
      'WantedBy': 'Creates a symlink under the target .wants directory when running systemctl enable.',
      'Restart': 'Configures whether the service shall be restarted when the service process exits (no, always, on-failure).',
    },
  },
  hcl: {
    keywords: ['resource', 'data', 'variable', 'output', 'locals', 'module', 'provider', 'terraform', 'required_providers', 'required_version', 'backend', 'for_each', 'count', 'depends_on', 'lifecycle', 'true', 'false', 'null'],
    builtins: ['var.', 'local.', 'module.', 'each.key', 'each.value', 'count.index', 'file()', 'templatefile()', 'merge()', 'concat()'],
    snippets: [
      { label: 'resource', insertText: 'resource "${1:aws_instance}" "${2:web}" {\n\t${3:ami = "ami-0c55b159cbfafe1f0"}\n}', detail: 'Terraform resource block' },
      { label: 'variable', insertText: 'variable "${1:name}" {\n\tdescription = "${2:Description}"\n\ttype        = ${3:string}\n\tdefault     = "${4}"\n}', detail: 'Terraform input variable' },
    ],
  },
  html: {
    keywords: ['<!DOCTYPE html>', 'html', 'head', 'body', 'div', 'span', 'section', 'main', 'header', 'footer', 'nav', 'button', 'input', 'form', 'label', 'a', 'img', 'script', 'style', 'link', 'meta'],
    builtins: ['class=', 'id=', 'href=', 'src=', 'type=', 'placeholder=', 'aria-label=', 'data-'],
    snippets: [
      { label: 'html5', insertText: '<!DOCTYPE html>\n<html lang="en">\n<head>\n\t<meta charset="UTF-8" />\n\t<meta name="viewport" content="width=device-width, initial-scale=1.0" />\n\t<title>${1:Document}</title>\n</head>\n<body>\n\t${2}\n</body>\n</html>', detail: 'HTML5 boilerplate' },
    ],
  },
  css: {
    keywords: ['display', 'flex', 'grid', 'position', 'relative', 'absolute', 'fixed', 'sticky', 'color', 'background', 'border', 'border-radius', 'padding', 'margin', 'width', 'height', 'gap', 'align-items', 'justify-content', 'transition', 'transform', 'z-index', '@media', '@keyframes', '@import'],
    builtins: ['var(--', 'calc(', 'clamp(', 'rgba(', 'linear-gradient(', 'minmax(', 'fit-content', '!important'],
    snippets: [
      { label: 'flex-center', insertText: 'display: flex;\nalign-items: center;\njustify-content: center;\ngap: ${1:0.5rem};', detail: 'Flexbox center layout' },
      { label: 'media', insertText: '@media (max-width: ${1:768px}) {\n\t${2}\n}', detail: 'Responsive media query' },
    ],
  },
  scss: { extends: 'css', keywords: ['@mixin', '@include', '@extend', '@use', '@forward', '@each', '@for', '@if', '@else'], builtins: ['map.get', 'color.adjust'], snippets: [{ label: 'mixin', insertText: '@mixin ${1:name}(${2:$arg}) {\n\t${3}\n}', detail: 'SCSS mixin' }] },
  less: { extends: 'css', keywords: ['@import', 'when'], builtins: ['darken(', 'lighten(', 'fade('], snippets: [] },
  xml: {
    keywords: ['<?xml version="1.0" encoding="UTF-8"?>', 'xmlns', 'xsi:schemaLocation'],
    builtins: [],
    snippets: [{ label: 'tag', insertText: '<${1:element}>${2}</${1:element}>', detail: 'XML element' }],
  },
  markdown: {
    keywords: ['```', '---', 'TODO', 'NOTE', 'WARNING', 'TIP', 'IMPORTANT'],
    builtins: ['[!NOTE]', '[!TIP]', '[!WARNING]', '[!IMPORTANT]', '[!CAUTION]'],
    snippets: [
      { label: 'code', insertText: '```${1:bash}\n${2}\n```', detail: 'Fenced code block' },
      { label: 'table', insertText: '| ${1:Column 1} | ${2:Column 2} |\n| --- | --- |\n| ${3:Value 1} | ${4:Value 2} |', detail: 'Markdown table' },
      { label: 'link', insertText: '[${1:label}](${2:https://})', detail: 'Markdown hyperlink' },
    ],
  },
  mdx: { extends: 'markdown', keywords: ['export', 'import', 'from'], builtins: [], snippets: [] },
  php: {
    keywords: ['<?php', 'abstract', 'array', 'as', 'break', 'case', 'catch', 'class', 'const', 'continue', 'declare', 'default', 'echo', 'else', 'elseif', 'empty', 'enum', 'extends', 'final', 'finally', 'fn', 'for', 'foreach', 'function', 'if', 'implements', 'include', 'interface', 'isset', 'match', 'namespace', 'new', 'null', 'private', 'protected', 'public', 'readonly', 'require', 'require_once', 'return', 'static', 'switch', 'throw', 'trait', 'try', 'use', 'while'],
    builtins: ['json_encode', 'json_decode', 'array_map', 'array_filter', 'explode', 'implode', 'str_contains', 'preg_match', 'PDO'],
    snippets: [{ label: 'fn', insertText: 'public function ${1:name}(${2:string $arg}): ${3:void}\n{\n\t${4}\n}', detail: 'PHP typed method' }],
  },
  ruby: {
    keywords: ['alias', 'and', 'begin', 'break', 'case', 'class', 'def', 'defined?', 'do', 'else', 'elsif', 'end', 'ensure', 'false', 'for', 'if', 'in', 'module', 'next', 'nil', 'not', 'or', 'redo', 'rescue', 'retry', 'return', 'self', 'super', 'then', 'true', 'undef', 'unless', 'until', 'when', 'while', 'yield', 'require', 'require_relative'],
    builtins: ['puts', 'pp', 'attr_accessor', 'attr_reader', 'map', 'select', 'reject', 'each', 'reduce', 'ENV', 'File.read', 'JSON.parse'],
    snippets: [{ label: 'def', insertText: 'def ${1:method_name}(${2:arg})\n\t${3}\nend', detail: 'Ruby method' }],
  },
  perl: {
    keywords: ['my', 'our', 'local', 'sub', 'use', 'strict', 'warnings', 'if', 'elsif', 'else', 'unless', 'while', 'for', 'foreach', 'return', 'next', 'last', 'die', 'print', 'say', 'chomp'],
    builtins: ['split', 'join', 'push', 'pop', 'shift', 'keys', 'values', 'exists', 'defined'],
    snippets: [{ label: 'header', insertText: '#!/usr/bin/env perl\nuse strict;\nuse warnings;\n\n${1}', detail: 'Strict Perl script header' }],
  },
  lua: {
    keywords: ['and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function', 'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while'],
    builtins: ['print', 'pairs', 'ipairs', 'table.insert', 'table.remove', 'string.format', 'string.match', 'pcall', 'xpcall', 'require', 'tonumber', 'tostring'],
    snippets: [{ label: 'fn', insertText: 'local function ${1:name}(${2:arg})\n\t${3}\nend', detail: 'Local Lua function' }],
  },
  kotlin: {
    keywords: ['abstract', 'actual', 'annotation', 'as', 'break', 'by', 'catch', 'class', 'companion', 'const', 'constructor', 'continue', 'crossinline', 'data', 'do', 'else', 'enum', 'expect', 'false', 'final', 'finally', 'for', 'fun', 'if', 'import', 'in', 'infix', 'init', 'inline', 'inner', 'interface', 'internal', 'is', 'lateinit', 'noinline', 'null', 'object', 'open', 'operator', 'out', 'override', 'package', 'private', 'protected', 'public', 'reified', 'return', 'sealed', 'suspend', 'this', 'throw', 'true', 'try', 'typealias', 'val', 'var', 'vararg', 'when', 'where', 'while'],
    builtins: ['println', 'listOf', 'mutableListOf', 'mapOf', 'emptyList', 'require', 'check', 'TODO', 'Result'],
    snippets: [{ label: 'data', insertText: 'data class ${1:Model}(\n\tval ${2:id}: ${3:String}\n)', detail: 'Kotlin data class' }],
  },
  swift: {
    keywords: ['actor', 'any', 'as', 'associatedtype', 'async', 'await', 'break', 'case', 'catch', 'class', 'continue', 'default', 'defer', 'deinit', 'do', 'else', 'enum', 'extension', 'fallthrough', 'false', 'fileprivate', 'for', 'func', 'guard', 'if', 'import', 'in', 'init', 'inout', 'internal', 'is', 'let', 'mutating', 'nil', 'open', 'operator', 'private', 'protocol', 'public', 'repeat', 'rethrows', 'return', 'self', 'Self', 'some', 'static', 'struct', 'subscript', 'super', 'switch', 'throw', 'throws', 'true', 'try', 'typealias', 'var', 'where', 'while'],
    builtins: ['print', 'fatalError', 'Result', 'Optional', 'Task', 'MainActor', 'Codable', 'Identifiable'],
    snippets: [{ label: 'guard', insertText: 'guard let ${1:val} = ${2:optional} else {\n\treturn${3}\n}', detail: 'Swift guard-let unwrap' }],
  },
  dart: {
    keywords: ['abstract', 'as', 'assert', 'async', 'await', 'break', 'case', 'catch', 'class', 'const', 'continue', 'covariant', 'default', 'deferred', 'do', 'dynamic', 'else', 'enum', 'export', 'extends', 'extension', 'external', 'factory', 'false', 'final', 'finally', 'for', 'Function', 'get', 'hide', 'if', 'implements', 'import', 'in', 'interface', 'is', 'late', 'library', 'mixin', 'new', 'null', 'on', 'operator', 'part', 'required', 'rethrow', 'return', 'sealed', 'set', 'show', 'static', 'super', 'switch', 'sync', 'this', 'throw', 'true', 'try', 'typedef', 'var', 'void', 'while', 'with', 'yield'],
    builtins: ['print', 'Future', 'Stream', 'List', 'Map', 'Set', 'Widget', 'BuildContext', 'StatelessWidget', 'StatefulWidget'],
    snippets: [{ label: 'fn', insertText: 'Future<${1:void}> ${2:loadData}() async {\n\t${3}\n}', detail: 'Async Future function' }],
  },
  r: {
    keywords: ['if', 'else', 'repeat', 'while', 'function', 'for', 'in', 'next', 'break', 'TRUE', 'FALSE', 'NULL', 'Inf', 'NaN', 'NA'],
    builtins: ['library', 'require', 'c', 'list', 'data.frame', 'read.csv', 'write.csv', 'summary', 'mean', 'median', 'sd', 'ggplot', 'aes', 'paste0', 'sprintf'],
    snippets: [{ label: 'fn', insertText: '${1:my_func} <- function(${2:x}) {\n\t${3:return(x)}\n}', detail: 'R function assignment' }],
  },
  scala: {
    keywords: ['abstract', 'case', 'catch', 'class', 'def', 'do', 'else', 'enum', 'export', 'extends', 'false', 'final', 'finally', 'for', 'given', 'if', 'implicit', 'import', 'lazy', 'match', 'new', 'null', 'object', 'override', 'package', 'private', 'protected', 'return', 'sealed', 'super', 'then', 'this', 'throw', 'trait', 'true', 'try', 'type', 'using', 'val', 'var', 'while', 'with', 'yield'],
    builtins: ['println', 'Option', 'Some', 'None', 'Either', 'Right', 'Left', 'Future', 'Seq', 'Map'],
    snippets: [{ label: 'caseclass', insertText: 'final case class ${1:Model}(${2:id: String})', detail: 'Scala case class' }],
  },
  clojure: {
    keywords: ['def', 'defn', 'defn-', 'defmacro', 'defprotocol', 'defrecord', 'let', 'fn', 'if', 'when', 'cond', 'case', 'do', 'loop', 'recur', 'ns', 'require', 'use', 'import', 'try', 'catch', 'finally', 'throw', 'true', 'false', 'nil'],
    builtins: ['println', 'prn', 'str', 'map', 'filter', 'reduce', 'assoc', 'dissoc', 'get', 'get-in', 'update', 'conj', 'into', 'atom', 'swap!', 'deref'],
    snippets: [{ label: 'defn', insertText: '(defn ${1:name}\n\t"${2:docstring}"\n\t[${3:args}]\n\t${4})', detail: 'Clojure function definition' }],
  },
  elixir: {
    keywords: ['after', 'and', 'case', 'catch', 'cond', 'def', 'defimpl', 'defmacro', 'defmodule', 'defp', 'defprotocol', 'defstruct', 'do', 'else', 'end', 'false', 'fn', 'for', 'if', 'in', 'nil', 'not', 'or', 'quote', 'raise', 'receive', 'rescue', 'true', 'try', 'unless', 'use', 'when', 'with'],
    builtins: ['IO.puts', 'IO.inspect', 'Enum.map', 'Enum.filter', 'Enum.reduce', 'Map.get', 'Map.put', 'GenServer', 'Task.async'],
    snippets: [{ label: 'defm', insertText: 'defmodule ${1:MyApp.Worker} do\n\t@moduledoc false\n\n\tdef ${2:run}(${3:arg}) do\n\t\t${4::ok}\n\tend\nend', detail: 'Elixir module & function' }],
  },
  graphql: {
    keywords: ['type', 'input', 'interface', 'union', 'enum', 'scalar', 'schema', 'query', 'mutation', 'subscription', 'fragment', 'on', 'implements', 'extend', 'directive'],
    builtins: ['ID', 'String', 'Int', 'Float', 'Boolean', '@deprecated', '@skip', '@include'],
    snippets: [{ label: 'type', insertText: 'type ${1:User} {\n\tid: ID!\n\t${2:name}: String!\n}', detail: 'GraphQL object type' }],
  },
  bicep: {
    keywords: ['param', 'var', 'resource', 'module', 'output', 'targetScope', 'existing', 'for', 'in', 'if', 'true', 'false', 'null'],
    builtins: ['resourceGroup()', 'subscription()', 'uniqueString()', 'environment()', 'string', 'int', 'bool', 'object', 'array'],
    snippets: [{ label: 'param', insertText: "@description('${2:Description}')\nparam ${1:location} string = resourceGroup().location", detail: 'Bicep parameter' }],
  },
  solidity: {
    keywords: ['pragma', 'solidity', 'contract', 'interface', 'library', 'abstract', 'function', 'modifier', 'event', 'error', 'struct', 'enum', 'mapping', 'public', 'external', 'internal', 'private', 'view', 'pure', 'payable', 'memory', 'storage', 'calldata', 'returns', 'return', 'emit', 'revert', 'require', 'if', 'else', 'for', 'while', 'constructor'],
    builtins: ['uint256', 'address', 'bool', 'bytes32', 'string', 'msg.sender', 'msg.value', 'block.timestamp', 'keccak256'],
    snippets: [{ label: 'contract', insertText: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.24;\n\ncontract ${1:Vault} {\n\t${2}\n}', detail: 'Solidity contract header' }],
  },
  sol: { extends: 'solidity', keywords: [], builtins: [], snippets: [] },
  handlebars: {
    keywords: ['if', 'else', 'unless', 'each', 'with', 'as', 'log', 'lookup'],
    builtins: ['@index', '@key', '@first', '@last', 'this'],
    snippets: [{ label: 'each', insertText: '{{#each ${1:items}}}\n\t{{this}}\n{{/each}}', detail: 'Handlebars loop' }],
  },
  razor: {
    keywords: ['@page', '@model', '@inject', '@using', '@code', '@functions', '@section', '@if', '@else', '@foreach', '@for', '@switch'],
    builtins: ['RenderBody()', 'RenderSectionAsync', 'ViewData', 'Html.Raw'],
    snippets: [],
  },
  coffee: {
    keywords: ['if', 'then', 'else', 'unless', 'switch', 'when', 'for', 'in', 'of', 'by', 'while', 'until', 'loop', 'class', 'extends', 'super', 'return', 'try', 'catch', 'finally', 'throw', 'true', 'false', 'null', 'yes', 'no'],
    builtins: ['console.log', 'JSON.stringify', 'Math'],
    snippets: [],
  },
  coffeescript: { extends: 'coffee', keywords: [], builtins: [], snippets: [] },
  'objective-c': {
    extends: 'c',
    keywords: ['@interface', '@implementation', '@end', '@property', '@synthesize', '@protocol', '@selector', '@autoreleasepool', 'YES', 'NO', 'nil', 'self', 'super'],
    builtins: ['NSString', 'NSArray', 'NSDictionary', 'NSLog', 'NSNumber', 'NSError'],
    snippets: [],
  },
  vb: {
    keywords: ['Imports', 'Namespace', 'Module', 'Class', 'Interface', 'Structure', 'Enum', 'Public', 'Private', 'Protected', 'Friend', 'Shared', 'Sub', 'Function', 'Property', 'Dim', 'Const', 'As', 'New', 'If', 'Then', 'Else', 'ElseIf', 'End', 'For', 'Each', 'Next', 'While', 'Do', 'Loop', 'Try', 'Catch', 'Finally', 'Return', 'True', 'False', 'Nothing'],
    builtins: ['Console.WriteLine', 'String', 'Integer', 'Boolean', 'List'],
    snippets: [],
  },
  fsharp: {
    keywords: ['let', 'rec', 'mutable', 'in', 'fun', 'function', 'match', 'with', 'if', 'then', 'elif', 'else', 'type', 'module', 'open', 'namespace', 'member', 'static', 'async', 'task', 'return', 'yield', 'try', 'finally', 'true', 'false'],
    builtins: ['printfn', 'Option', 'Some', 'None', 'Result', 'Ok', 'Error', 'List.map', 'List.filter', 'Async.RunSynchronously'],
    snippets: [{ label: 'letfn', insertText: 'let ${1:compute} (${2:x}) =\n\t${3:x}', detail: 'F# function binding' }],
  },
  julia: {
    keywords: ['function', 'macro', 'struct', 'mutable', 'abstract', 'primitive', 'module', 'baremodule', 'using', 'import', 'export', 'if', 'elseif', 'else', 'for', 'while', 'in', 'try', 'catch', 'finally', 'begin', 'end', 'return', 'break', 'continue', 'let', 'const', 'global', 'local', 'true', 'false', 'nothing'],
    builtins: ['println', 'push!', 'pop!', 'collect', 'map', 'filter', 'reshape', 'zeros', 'ones'],
    snippets: [{ label: 'fn', insertText: 'function ${1:solve}(${2:x})\n\t${3:return x}\nend', detail: 'Julia function' }],
  },
  pascal: {
    keywords: ['program', 'unit', 'uses', 'interface', 'implementation', 'type', 'var', 'const', 'begin', 'end', 'procedure', 'function', 'if', 'then', 'else', 'case', 'of', 'for', 'to', 'downto', 'do', 'while', 'repeat', 'until', 'record', 'class', 'try', 'except', 'finally', 'true', 'false', 'nil'],
    builtins: ['WriteLn', 'ReadLn', 'Length', 'IntToStr', 'StrToInt'],
    snippets: [],
  },
  protobuf: {
    keywords: ['syntax', 'package', 'import', 'option', 'message', 'enum', 'service', 'rpc', 'returns', 'repeated', 'optional', 'oneof', 'map', 'reserved'],
    builtins: ['"proto3"', 'string', 'int32', 'int64', 'uint64', 'bool', 'double', 'bytes', 'google.protobuf.Timestamp'],
    snippets: [{ label: 'msg', insertText: 'message ${1:Item} {\n\tstring ${2:id} = 1;\n\tstring ${3:name} = 2;\n}', detail: 'Protobuf message' }],
  },
  pug: {
    keywords: ['doctype', 'html', 'head', 'body', 'block', 'extends', 'include', 'mixin', 'each', 'in', 'if', 'else', 'case', 'when'],
    builtins: [],
    snippets: [],
  },
  twig: {
    keywords: ['block', 'extends', 'include', 'for', 'in', 'if', 'elseif', 'else', 'set', 'macro', 'import', 'filter', 'endblock', 'endfor', 'endif'],
    builtins: ['loop.index', 'loop.first', 'loop.last'],
    snippets: [],
  },
  restructuredtext: {
    keywords: ['.. code-block::', '.. note::', '.. warning::', '.. toctree::', '.. image::'],
    builtins: [],
    snippets: [],
  },
  systemverilog: {
    keywords: ['module', 'endmodule', 'input', 'output', 'inout', 'logic', 'wire', 'reg', 'parameter', 'localparam', 'always_ff', 'always_comb', 'always', 'posedge', 'negedge', 'begin', 'end', 'if', 'else', 'case', 'endcase', 'assign', 'typedef', 'enum', 'struct', 'interface', 'modport', 'generate', 'endgenerate'],
    builtins: ['$display', '$finish', '$clog2'],
    snippets: [{ label: 'alwaysff', insertText: 'always_ff @(posedge ${1:clk} or negedge ${2:rst_n}) begin\n\tif (!${2:rst_n}) begin\n\t\t${3}\n\tend else begin\n\t\t${4}\n\tend\nend', detail: 'Synthesizable flip-flop block' }],
  },
  scheme: {
    keywords: ['define', 'lambda', 'let', 'let*', 'if', 'cond', 'case', 'begin', 'quote', 'set!', 'and', 'or', 'not'],
    builtins: ['display', 'newline', 'car', 'cdr', 'cons', 'list', 'map', 'apply', 'null?'],
    snippets: [],
  },
  tcl: {
    keywords: ['set', 'proc', 'if', 'elseif', 'else', 'for', 'foreach', 'while', 'switch', 'return', 'expr', 'puts', 'source', 'package', 'require', 'namespace', 'variable', 'upvar'],
    builtins: ['string', 'list', 'lappend', 'lindex', 'llength', 'dict', 'regexp', 'regsub', 'file', 'exec'],
    snippets: [],
  },
  wgsl: {
    keywords: ['fn', 'var', 'let', 'const', 'struct', 'alias', 'if', 'else', 'for', 'while', 'loop', 'break', 'continue', 'return', 'discard', '@vertex', '@fragment', '@compute', '@workgroup_size', '@binding', '@group', '@location', '@builtin'],
    builtins: ['vec2f', 'vec3f', 'vec4f', 'mat4x4f', 'f32', 'u32', 'i32', 'dot', 'cross', 'normalize', 'clamp', 'mix', 'textureSample'],
    snippets: [{ label: 'vs', insertText: '@vertex\nfn vs_main(@location(0) pos: vec3f) -> @builtin(position) vec4f {\n\treturn vec4f(pos, 1.0);\n}', detail: 'WGSL vertex shader entrypoint' }],
  },
  apex: {
    extends: 'java',
    keywords: ['trigger', 'before', 'after', 'insert', 'update', 'delete', 'undelete', 'sharing', 'without', 'with', 'SELECT', 'FROM', 'WHERE'],
    builtins: ['System.debug', 'Trigger.new', 'Trigger.oldMap', 'Database.query', 'Schema'],
    snippets: [],
  },
  abap: {
    keywords: ['REPORT', 'DATA', 'TYPES', 'CONSTANTS', 'FIELD-SYMBOLS', 'SELECT', 'FROM', 'INTO', 'WHERE', 'LOOP', 'AT', 'ENDLOOP', 'IF', 'ELSE', 'ENDIF', 'METHOD', 'ENDMETHOD', 'CLASS', 'ENDCLASS', 'TRY', 'CATCH', 'ENDTRY', 'WRITE'],
    builtins: ['abap_true', 'abap_false', 'sy-subrc', 'sy-tabix'],
    snippets: [],
  },
  azcli: {
    keywords: ['az', 'login', 'account', 'group', 'vm', 'aks', 'acr', 'storage', 'network', 'webapp', 'keyvault', 'create', 'list', 'show', 'delete', 'update'],
    builtins: ['--resource-group', '--name', '--location', '--output table', '--output json', '--query'],
    snippets: [],
  },
  sparql: {
    keywords: ['PREFIX', 'SELECT', 'DISTINCT', 'WHERE', 'FILTER', 'OPTIONAL', 'UNION', 'ORDER BY', 'LIMIT', 'OFFSET', 'GROUP BY', 'CONSTRUCT', 'ASK', 'DESCRIBE'],
    builtins: ['COUNT', 'STR', 'LANG', 'REGEX', 'BOUND'],
    snippets: [],
  },
  redis: {
    keywords: ['GET', 'SET', 'DEL', 'EXISTS', 'EXPIRE', 'TTL', 'INCR', 'DECR', 'MGET', 'MSET', 'HGET', 'HSET', 'HGETALL', 'LPUSH', 'RPUSH', 'LPOP', 'LRANGE', 'SADD', 'SMEMBERS', 'ZADD', 'ZRANGE', 'PUBLISH', 'SUBSCRIBE', 'SCAN', 'KEYS', 'INFO', 'PING'],
    builtins: ['EX', 'PX', 'NX', 'XX', 'MATCH', 'COUNT'],
    snippets: [],
  },
  cypher: {
    keywords: ['MATCH', 'OPTIONAL MATCH', 'WHERE', 'RETURN', 'CREATE', 'MERGE', 'SET', 'DELETE', 'DETACH DELETE', 'REMOVE', 'WITH', 'ORDER BY', 'LIMIT', 'UNWIND', 'CALL'],
    builtins: ['COUNT', 'COLLECT', 'KEYS', 'LABELS', 'TYPE', 'ID', 'COALESCE'],
    snippets: [],
  },
  liquid: {
    keywords: ['if', 'elsif', 'else', 'unless', 'case', 'when', 'for', 'in', 'break', 'continue', 'assign', 'capture', 'render', 'include', 'endif', 'endfor'],
    builtins: ['forloop.index', 'forloop.first', 'forloop.last', 'upcase', 'downcase', 'escape', 'json'],
    snippets: [],
  },
  typespec: {
    keywords: ['import', 'using', 'namespace', 'model', 'scalar', 'enum', 'union', 'interface', 'op', 'is', 'extends', 'alias', '@doc', '@route', '@get', '@post', '@put', '@delete', '@body', '@path', '@query'],
    builtins: ['string', 'int32', 'int64', 'float64', 'boolean', 'utcDateTime', 'Record'],
    snippets: [{ label: 'model', insertText: 'model ${1:Resource} {\n\t@key id: string;\n\t${2:name}: string;\n}', detail: 'TypeSpec model' }],
  },
  plaintext: {
    keywords: ['TODO', 'FIXME', 'NOTE', 'WARNING', 'IMPORTANT', 'HACK'],
    builtins: [],
    snippets: [
      { label: 'todo', insertText: 'TODO(${1:owner}): ${2:description}', detail: 'TODO task note' },
    ],
  },
};

// Resolved inheritance cache
const resolvedCache = new Map<string, Required<LanguageIntelligenceSpec>>();

export function getLanguageSpec(languageId: string): Required<LanguageIntelligenceSpec> {
  const cleanId = (languageId || 'plaintext').toLowerCase().trim();
  const cached = resolvedCache.get(cleanId);
  if (cached) return cached;

  const visited = new Set<string>();
  const collect = (id: string): Required<LanguageIntelligenceSpec> => {
    if (visited.has(id)) {
      return { extends: '', keywords: [], builtins: [], snippets: [], docs: {} };
    }
    visited.add(id);
    const own = RAW_SPECS[id];
    if (!own) {
      return { extends: '', keywords: [], builtins: [], snippets: [], docs: {} };
    }
    const parent = own.extends ? collect(own.extends) : null;
    if (!parent) {
      return {
        extends: own.extends || '',
        keywords: [...own.keywords],
        builtins: [...own.builtins],
        snippets: [...own.snippets],
        docs: { ...(own.docs || {}) },
      };
    }
    return {
      extends: own.extends || '',
      keywords: Array.from(new Set([...own.keywords, ...parent.keywords])),
      builtins: Array.from(new Set([...own.builtins, ...parent.builtins])),
      snippets: [...own.snippets, ...parent.snippets],
      docs: { ...parent.docs, ...(own.docs || {}) },
    };
  };

  const spec = collect(cleanId);
  resolvedCache.set(cleanId, spec);
  return spec;
}

// ─── Buffer Symbol Indexing ───────────────────────────────────────────────────
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'this', 'that', 'true', 'false', 'null', 'none', 'void',
]);

export function extractBufferSymbols(text: string, maxLines = 4000, maxSymbols = 250): string[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/, maxLines);
  const seen = new Set<string>();
  const tokenRegex = /[A-Za-z_$][A-Za-z0-9_$-]{2,48}/g;

  for (let i = 0; i < lines.length; i++) {
    let m: RegExpExecArray | null;
    tokenRegex.lastIndex = 0;
    while ((m = tokenRegex.exec(lines[i])) !== null) {
      const tok = m[0];
      if (!STOP_WORDS.has(tok.toLowerCase())) {
        seen.add(tok);
        if (seen.size >= maxSymbols) return Array.from(seen);
      }
    }
  }
  return Array.from(seen);
}

// ─── Document Outline Extraction ──────────────────────────────────────────────
export function extractDocumentOutline(text: string, languageId: string, maxItems = 120): OutlineSymbol[] {
  if (!text) return [];
  const id = (languageId || 'plaintext').toLowerCase();
  const lines = text.split(/\r?\n/);
  const items: OutlineSymbol[] = [];

  for (let i = 0; i < lines.length && items.length < maxItems; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) continue;

    // INI / TOML / Systemd section headers
    if (id === 'ini' || id === 'toml' || id === 'systemd') {
      const sec = trimmed.match(/^\[+([^\]]+)\]+$/);
      if (sec) {
        items.push({ name: sec[1].trim(), kind: 'section', line: i + 1 });
        continue;
      }
    }

    // Markdown / MDX headings
    if (id === 'markdown' || id === 'mdx') {
      const h = trimmed.match(/^(#{1,4})\s+(.+)/);
      if (h) {
        items.push({ name: `${h[1]} ${h[2].trim()}`, kind: 'heading', line: i + 1 });
        continue;
      }
    }

    // Nginx server / location / upstream blocks
    if (id === 'nginx') {
      const ngx = trimmed.match(/^(server|upstream|location\s+[^\{]+)\s*\{/);
      if (ngx) {
        items.push({ name: ngx[1].trim(), kind: 'section', line: i + 1 });
        continue;
      }
    }

    // HCL blocks
    if (id === 'hcl' || id === 'bicep') {
      const hclMatch = trimmed.match(/^(resource|data|module|variable|output|provider)\s+([^{]+)/);
      if (hclMatch) {
        items.push({ name: `${hclMatch[1]} ${hclMatch[2].replace(/["']/g, '').trim()}`, kind: 'section', line: i + 1 });
        continue;
      }
    }

    // General programming symbols (TS/JS/Python/Rust/Go/Java/PHP/Ruby/Shell)
    const fnMatch =
      trimmed.match(/^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/) ||
      trimmed.match(/^(?:async\s+)?def\s+([A-Za-z_][\w]*)\s*\(/) ||
      trimmed.match(/^(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_][\w]*)/) ||
      trimmed.match(/^func\s+(?:\([^)]*\)\s*)?([A-Za-z_][\w]*)\s*\(/) ||
      trimmed.match(/^(?:export\s+)?(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/) ||
      trimmed.match(/^([A-Za-z_][\w-]*)\s*\(\s*\)\s*\{/);

    if (fnMatch) {
      items.push({ name: fnMatch[1], kind: 'function', line: i + 1 });
      continue;
    }

    const clsMatch =
      trimmed.match(/^(?:export\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/) ||
      trimmed.match(/^(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/) ||
      trimmed.match(/^(?:pub\s+)?(?:struct|enum|trait|impl)\s+([A-Za-z_][\w]*)/) ||
      trimmed.match(/^type\s+([A-Za-z_][\w]*)\s+(?:struct|interface)\b/);

    if (clsMatch) {
      items.push({ name: clsMatch[1], kind: 'class', line: i + 1 });
    }
  }

  return items;
}

// ─── Structured Document / Config Validation ──────────────────────────────────
export function validateStructuredDocument(languageId: string, text: string): { valid: boolean; issues: ValidationIssue[] } {
  const id = (languageId || '').toLowerCase();
  const issues: ValidationIssue[] = [];

  if (!text.trim()) {
    return { valid: true, issues };
  }

  if (id === 'json') {
    try {
      JSON.parse(text);
    } catch (err: any) {
      const msg = String(err?.message || 'Invalid JSON syntax');
      const posMatch = msg.match(/position\s+(\d+)/i);
      let line = 1;
      if (posMatch) {
        const offset = Math.min(text.length, parseInt(posMatch[1], 10));
        line = text.slice(0, offset).split('\n').length;
      }
      issues.push({ line, message: msg, severity: 'error' });
    }
    return { valid: issues.length === 0, issues };
  }

  const lines = text.split(/\r?\n/);

  if (id === 'yaml') {
    for (let i = 0; i < lines.length; i++) {
      if (/^\t+/.test(lines[i])) {
        issues.push({ line: i + 1, message: 'YAML forbids leading tab characters; use spaces for indentation.', severity: 'error' });
      }
    }
  } else if (id === 'toml' || id === 'ini' || id === 'systemd') {
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t || t.startsWith('#') || t.startsWith(';')) continue;
      if (t.startsWith('[') && !t.includes(']')) {
        issues.push({ line: i + 1, message: 'Unclosed section header `[` in configuration.', severity: 'error' });
      }
    }
  } else if (id === 'nginx') {
    let balance = 0;
    for (let i = 0; i < lines.length; i++) {
      const clean = lines[i].replace(/#.*/, '');
      for (const ch of clean) {
        if (ch === '{') balance++;
        else if (ch === '}') balance--;
        if (balance < 0) {
          issues.push({ line: i + 1, message: 'Unexpected closing brace `}`.', severity: 'error' });
          balance = 0;
        }
      }
    }
    if (balance > 0) {
      issues.push({ line: lines.length, message: `Missing ${balance} closing brace(s) \`}\`.`, severity: 'error' });
    }
  }

  return { valid: issues.length === 0, issues };
}

export function detectLineEnding(text: string): 'LF' | 'CRLF' {
  return text.includes('\r\n') ? 'CRLF' : 'LF';
}

export function parseEditorConfigForFile(editorConfigText: string, fileName: string): EditorConfigRules {
  if (!editorConfigText) return {};
  const rules: EditorConfigRules = {};
  const lines = editorConfigText.split(/\r?\n/);
  let currentMatch = false;

  const base = fileName.split('/').pop() || fileName;
  const matchesGlob = (glob: string): boolean => {
    const g = glob.trim();
    if (g === '*') return true;
    if (g.startsWith('*.')) {
      const exts = g.slice(2).replace(/^\{|\}$/g, '').split(',').map(s => s.trim());
      return exts.some(ext => base.endsWith(`.${ext}`));
    }
    return base === g;
  };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const sec = line.match(/^\[(.+)\]$/);
    if (sec) {
      currentMatch = sec[1].split(',').some(matchesGlob);
      continue;
    }
    if (!currentMatch) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim().toLowerCase();
    const val = line.slice(eqIdx + 1).trim().toLowerCase();

    if (key === 'indent_size') {
      const parsed = parseInt(val, 10);
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 8) rules.indentSize = parsed;
    } else if (key === 'indent_style' && (val === 'space' || val === 'tab')) {
      rules.indentStyle = val;
    } else if (key === 'trim_trailing_whitespace') {
      rules.trimTrailingWhitespace = val === 'true';
    } else if (key === 'insert_final_newline') {
      rules.insertFinalNewline = val === 'true';
    }
  }
  return rules;
}

// ─── Custom Monarch Tokenizers for Missing Server/DevOps Languages ────────────
function registerCustomMonarchSyntaxes(monaco: any): void {
  if (!monaco?.languages) return;
  const existing = new Set<string>(
    (monaco.languages.getLanguages?.() || []).map((l: any) => String(l.id).toLowerCase())
  );

  const ensureLang = (id: string, tokenizer: any, config?: any) => {
    if (existing.has(id)) return;
    existing.add(id);
    monaco.languages.register({ id });
    monaco.languages.setMonarchTokensProvider(id, tokenizer);
    if (config) {
      monaco.languages.setLanguageConfiguration(id, config);
    }
  };

  const hashConfig = {
    comments: { lineComment: '#' },
    brackets: [['{', '}'], ['[', ']'], ['(', ')']],
    autoClosingPairs: [
      { open: '{', close: '}' },
      { open: '[', close: ']' },
      { open: '(', close: ')' },
      { open: '"', close: '"' },
      { open: "'", close: "'" },
    ],
  };

  ensureLang('toml', {
    tokenizer: {
      root: [
        [/#.*$/, 'comment'],
        [/^\s*\[+[^\]]+\]+/, 'type.identifier'],
        [/[A-Za-z0-9_-]+(?=\s*=)/, 'keyword'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'[^']*'/, 'string'],
        [/\b(true|false)\b/, 'keyword'],
        [/\d+(\.\d+)?/, 'number'],
      ],
    },
  }, hashConfig);

  ensureLang('dotenv', {
    tokenizer: {
      root: [
        [/^\s*#.*$/, 'comment'],
        [/^\s*(?:export\s+)?[A-Za-z_][A-Za-z0-9_]*(?==)/, 'keyword'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'[^']*'/, 'string'],
        [/\$\{[^}]+\}/, 'variable'],
        [/\d+/, 'number'],
      ],
    },
  }, hashConfig);

  ensureLang('systemd', {
    tokenizer: {
      root: [
        [/^\s*[#;].*$/, 'comment'],
        [/^\s*\[[A-Za-z]+\]/, 'type'],
        [/^[A-Za-z0-9_-]+(?==)/, 'keyword'],
        [/%[A-Za-z]/, 'variable'],
        [/\b(true|false|yes|no|simple|forking|oneshot|notify|always|on-failure)\b/, 'number'],
      ],
    },
  }, hashConfig);

  ensureLang('nginx', {
    tokenizer: {
      root: [
        [/#.*$/, 'comment'],
        [/\$[A-Za-z_][A-Za-z0-9_]*/, 'variable'],
        [/\b(http|server|location|upstream|events|listen|server_name|root|index|proxy_pass|proxy_set_header|proxy_http_version|return|rewrite|try_files|ssl_certificate|ssl_certificate_key|ssl_protocols|access_log|error_log|gzip|add_header|include|client_max_body_size)\b/, 'keyword'],
        [/"([^"\\]|\\.)*"/, 'string'],
        [/'[^']*'/, 'string'],
        [/\d+[kmgKMG]?/, 'number'],
        [/[{}();]/, 'delimiter'],
      ],
    },
  }, hashConfig);

  ensureLang('wgsl', {
    tokenizer: {
      root: [
        [/\/\/.*$/, 'comment'],
        [/@[A-Za-z_][A-Za-z0-9_]*/, 'annotation'],
        [/\b(fn|var|let|const|struct|alias|if|else|for|while|loop|break|continue|return|discard)\b/, 'keyword'],
        [/\b(vec2f|vec3f|vec4f|mat4x4f|f32|u32|i32|bool)\b/, 'type'],
        [/\d+(\.\d+)?[fu]?/, 'number'],
      ],
    },
  });
}

// ─── Monaco Provider Registration (Idempotent) ────────────────────────────────
const providerRegisteredMonaco = new WeakSet<object>();

export interface TextPositionLike {
  lineNumber: number;
  column: number;
}

export interface WordRangeLike {
  word: string;
  startColumn: number;
  endColumn: number;
}

/**
 * Extracts qualified token prefixes such as `console.lo`, `std::c`, `@data`, or `println!`
 * so member/decorator/macro suggestions match reliably without duplicating prefixes.
 */
export function extractQualifiedPrefix(lineContent: string, column: number): string {
  const beforeCursor = (lineContent || '').slice(0, Math.max(0, column - 1));
  const match = beforeCursor.match(/([A-Za-z_$@][A-Za-z0-9_$!.:-]*)$/);
  return match ? match[1] : '';
}

/**
 * Resolves the replacement range and filterText for a suggestion entry so both plain
 * identifiers and dotted/scoped/decorator/macro completions match cleanly in Monaco.
 */
export function computeCompletionRangeAndFilter(
  label: string,
  lineContent: string,
  position: TextPositionLike,
  word: WordRangeLike
): {
  range: {
    startLineNumber: number;
    endLineNumber: number;
    startColumn: number;
    endColumn: number;
  };
  filterText: string;
} {
  const defaultRange = {
    startLineNumber: position.lineNumber,
    endLineNumber: position.lineNumber,
    startColumn: word.startColumn,
    endColumn: word.endColumn,
  };
  const qualifiedPrefix = extractQualifiedPrefix(lineContent, position.column);
  if (
    qualifiedPrefix &&
    qualifiedPrefix.length > word.word.length &&
    label.toLowerCase().startsWith(qualifiedPrefix.toLowerCase())
  ) {
    return {
      range: {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: Math.max(1, position.column - qualifiedPrefix.length),
        endColumn: position.column,
      },
      filterText: label,
    };
  }
  return {
    range: defaultRange,
    filterText: label,
  };
}

export function registerAllLanguageProviders(
  monaco: any,
  options: {
    isSuggestionsEnabled: () => boolean;
    getOpenDocuments?: () => OpenDocumentContext[];
  }
): void {
  if (!monaco?.languages || providerRegisteredMonaco.has(monaco)) {
    return;
  }
  providerRegisteredMonaco.add(monaco);

  // Register custom Monarch tokenizers for TOML, dotenv, systemd, nginx, WGSL if missing
  registerCustomMonarchSyntaxes(monaco);

  const uniqueLangIds = Array.from(new Set(ALL_LANGUAGES.map(l => l.id)));

  for (const langId of uniqueLangIds) {
    const spec = getLanguageSpec(langId);
    const commentPrefix = getLanguageCommentPrefix(langId);

    monaco.languages.registerCompletionItemProvider(langId, {
      triggerCharacters: ['.', ':', '/', '$', '@', '[', '-'],
      provideCompletionItems(model: any, position: any) {
        if (!options.isSuggestionsEnabled()) {
          return { suggestions: [] };
        }

        const lineContent = model.getLineContent(position.lineNumber) || '';
        const textBeforeCursor = lineContent.slice(0, position.column - 1).trimStart();
        if (
          commentPrefix.line &&
          textBeforeCursor.startsWith(commentPrefix.line) &&
          !/(TODO|FIXME|@param|@return)/i.test(textBeforeCursor)
        ) {
          return { suggestions: [] };
        }

        const word = model.getWordUntilPosition(position);
        const resolveItemMeta = (label: string) =>
          computeCompletionRangeAndFilter(label, lineContent, position, word);

        const seenLabels = new Set<string>();
        const suggestions: any[] = [];

        for (const snip of spec.snippets) {
          if (seenLabels.has(snip.label)) continue;
          seenLabels.add(snip.label);
          const { range, filterText } = resolveItemMeta(snip.label);
          suggestions.push({
            label: snip.label,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: snip.insertText,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            filterText,
            detail: `${snip.detail} (${langId})`,
            documentation: snip.documentation || spec.docs[snip.label] || snip.insertText,
            sortText: `0_${snip.label}`,
            range,
          });
        }

        for (const builtin of spec.builtins) {
          if (seenLabels.has(builtin)) continue;
          seenLabels.add(builtin);
          const { range, filterText } = resolveItemMeta(builtin);
          suggestions.push({
            label: builtin,
            kind: monaco.languages.CompletionItemKind.Function,
            insertText: builtin,
            filterText,
            detail: `${langId} built-in`,
            documentation: spec.docs[builtin],
            sortText: `1_${builtin}`,
            range,
          });
        }

        for (const kw of spec.keywords) {
          if (seenLabels.has(kw)) continue;
          seenLabels.add(kw);
          const { range, filterText } = resolveItemMeta(kw);
          suggestions.push({
            label: kw,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: kw,
            filterText,
            detail: `${langId} keyword`,
            documentation: spec.docs[kw],
            sortText: `2_${kw}`,
            range,
          });
        }

        // Dynamic symbols from active document + other open tabs in same language
        const bufferSymbols = extractBufferSymbols(model.getValue(), 2500, 180);
        const extraDocs = options.getOpenDocuments?.() || [];
        for (const doc of extraDocs) {
          if (doc.language === langId && doc.content) {
            for (const sym of extractBufferSymbols(doc.content, 800, 60)) {
              if (!bufferSymbols.includes(sym)) bufferSymbols.push(sym);
            }
          }
        }

        for (const sym of bufferSymbols) {
          if (sym === word.word || seenLabels.has(sym)) continue;
          seenLabels.add(sym);
          const { range, filterText } = resolveItemMeta(sym);
          suggestions.push({
            label: sym,
            kind: monaco.languages.CompletionItemKind.Variable,
            insertText: sym,
            filterText,
            detail: 'Document symbol',
            sortText: `3_${sym}`,
            range,
          });
        }

        return { suggestions };
      },
    });

    if (Object.keys(spec.docs).length > 0) {
      monaco.languages.registerHoverProvider(langId, {
        provideHover(model: any, position: any) {
          const word = model.getWordAtPosition(position);
          if (!word) return null;
          const docText = spec.docs[word.word];
          if (!docText) return null;
          return {
            range: new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn),
            contents: [
              { value: `**${word.word}** _(${langId})_` },
              { value: docText },
            ],
          };
        },
      });
    }
  }
}
