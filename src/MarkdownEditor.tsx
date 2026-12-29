import { Fragment, useRef, useState } from 'react';
import type { Attachment } from './cardTools';
export function safeLink(value: string) {
  try {
    const u = new URL(value);
    return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password
      ? u.href
      : undefined;
  } catch {
    return undefined;
  }
}
export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/(```[^\n]*\n[\s\S]*?```)/g);
  return (
    <div className="markdown">
      {blocks.map((block, i) => {
        if (block.startsWith('```')) {
          const end = block.indexOf('\n');
          return (
            <pre key={i}>
              <small>{block.slice(3, end) || 'Código'}</small>
              <code>{block.slice(end + 1, -3)}</code>
            </pre>
          );
        }
        return (
          <div key={i}>
            {block
              .split(/(!?\[[^\]]*\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|`[^`]+`)/g)
              .map((part, j) => {
                const link = part.match(/^(!?)\[([^\]]*)\]\(([^)]+)\)$/);
                if (link) {
                  const url = safeLink(link[3]);
                  if (url)
                    return link[1] ? (
                      <a key={j} href={url} target="_blank" rel="noreferrer">
                        <img
                          src={url}
                          alt={link[2] || 'Imagen adjunta'}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                      </a>
                    ) : (
                      <a key={j} href={url} target="_blank" rel="noreferrer">
                        {link[2] || url}
                      </a>
                    );
                }
                if (part.startsWith('**') && part.endsWith('**'))
                  return <strong key={j}>{part.slice(2, -2)}</strong>;
                if (part.startsWith('`') && part.endsWith('`'))
                  return <code key={j}>{part.slice(1, -1)}</code>;
                return <Fragment key={j}>{part}</Fragment>;
              })}
          </div>
        );
      })}
    </div>
  );
}
const languages = [
  'plaintext',
  'javascript',
  'typescript',
  'tsx',
  'jsx',
  'html',
  'css',
  'scss',
  'json',
  'yaml',
  'xml',
  'sql',
  'csharp',
  'python',
  'java',
  'kotlin',
  'swift',
  'go',
  'rust',
  'cpp',
  'c',
  'php',
  'ruby',
  'bash',
  'powershell',
  'dockerfile',
  'markdown',
  'graphql',
  'ini',
  'diff',
  'r',
  'dart',
  'lua',
  'perl',
  'scala',
  'vbnet',
  'fsharp',
  'objectivec',
];
export function MarkdownEditor({
  value,
  onChange,
  upload,
  disabled = false,
  maxLength = 16000,
}: {
  value: string;
  onChange: (s: string) => void;
  upload?: (file: File) => Promise<Attachment>;
  disabled?: boolean;
  maxLength?: number;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [language, setLanguage] = useState('javascript');
  const [link, setLink] = useState('');
  const [failure, setFailure] = useState('');
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState(false);
  function insert(text: string) {
    const el = input.current;
    const a = el?.selectionStart ?? value.length,
      b = el?.selectionEnd ?? a;
    onChange(value.slice(0, a) + text + value.slice(b));
  }
  return (
    <div className="md-editor">
      <div className="editor-toolbar">
        <button type="button" disabled={disabled || uploading} onClick={() => insert('**texto**')}>
          Negrita
        </button>
        <select
          aria-label="Lenguaje del código"
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
        >
          {languages.map((l) => (
            <option key={l}>{l}</option>
          ))}
        </select>
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() =>
            insert(
              '\n```' +
                language +
                '\n' +
                (input.current?.value.substring(
                  input.current.selectionStart,
                  input.current.selectionEnd,
                ) || '// Tu código') +
                '\n```\n',
            )
          }
        >
          Insertar código
        </button>
        <button type="button" onClick={() => setPreview(!preview)}>
          {preview ? 'Editar' : 'Vista previa'}
        </button>
      </div>
      <label>
        Comentario
        <textarea
          ref={input}
          value={value}
          maxLength={maxLength}
          disabled={disabled || uploading}
          rows={7}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Escribí tu comentario. El código es opcional."
        />
      </label>
      {preview && <Markdown text={value} />}
      <div className="editor-toolbar">
        <input
          aria-label="Enlace para insertar"
          placeholder="https://…"
          value={link}
          onChange={(e) => setLink(e.target.value)}
        />
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => {
            const url = safeLink(link);
            if (!url) {
              setFailure('Ingresá un enlace HTTP o HTTPS válido.');
              return;
            }
            insert('[Enlace](' + url + ')');
            setLink('');
            setFailure('');
          }}
        >
          Insertar enlace
        </button>
      </div>
      {upload && (
        <label className="upload">
          Adjuntar foto o documento a la tarjeta
          <input
            type="file"
            disabled={disabled || uploading}
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              setUploading(true);
              setFailure('');
              try {
                const a = await upload(file);
                const image = file.type.startsWith('image/');
                onChange(
                  value +
                    '\n' +
                    (image ? '!' : '') +
                    '[' +
                    a.name.replace(/[[\]]/g, '') +
                    '](' +
                    a.url +
                    ')\n',
                );
              } catch (e) {
                setFailure(e instanceof Error ? e.message : 'No se pudo adjuntar.');
              } finally {
                setUploading(false);
              }
            }}
          />
          <small>
            {uploading
              ? 'Adjuntando…'
              : 'El archivo se adjunta ahora a la tarjeta. Al publicar, también quedará enlazado en el comentario. Hasta 10 MB por archivo.'}
          </small>
        </label>
      )}
      {failure && (
        <p role="alert" className="error">
          {failure}
        </p>
      )}
    </div>
  );
}
