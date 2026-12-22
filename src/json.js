// JSON.parse says *that* a block is broken; its message does not always say *where*. This checker finds the place
// and tells real mistakes apart from deliberate shortcuts ("...") that people put in documentation.

const SHORTCUT = /^(?:\.\.\.|…|<[\p{L}_][^<>\n]*>)/u;

class Problem extends Error {
  constructor(message, position) { super(message); this.position = position; }
}

export function checkJson(text, { comments = false, several = false } = {}) {
  const state = { text, i: 0, comments, sawComment: -1, sawTrailingComma: -1, shortcut: false };
  try {
    space(state);
    value(state);
    space(state);
    // Several objects in one block (alternatives, a log) are fine in documentation.
    while (several && state.i < text.length && /[[{]/.test(text[state.i])) { value(state); space(state); }
    if (state.i < text.length) throw new Problem(`unexpected ${show(state)} after the end of the value`, state.i);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    return { ok: false, shortcut: state.shortcut, message: error.message, position: Math.min(error.position, text.length) };
  }
  if (state.shortcut) return { ok: false, shortcut: true, message: 'has a "..." placeholder', position: 0 };
  if (!comments && state.sawComment >= 0) return { ok: false, comment: true, message: 'JSON has no comments (label the block jsonc if they are intended)', position: state.sawComment };
  if (!comments && state.sawTrailingComma >= 0) return { ok: false, message: 'trailing comma', position: state.sawTrailingComma };
  return { ok: true };
}

const show = ({ text, i }) => (i >= text.length ? 'end of block' : JSON.stringify(String.fromCodePoint(text.codePointAt(i))));

function space(state) {
  const { text } = state;
  for (;;) {
    while (state.i < text.length && ' \t\n\r'.includes(text[state.i])) state.i++;
    const shortcut = SHORTCUT.exec(text.slice(state.i, state.i + 80));
    if (shortcut) { state.shortcut = true; state.i += shortcut[0].length; continue; }
    const comment = /^(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|#[^\n]*)/.exec(text.slice(state.i, state.i + 4000));
    if (!comment) return;
    if (/\.\.\.|…/.test(comment[0])) state.shortcut = true;
    if (state.sawComment < 0) state.sawComment = state.i;
    state.i += comment[0].length;
  }
}

function value(state) {
  const { text } = state;
  const char = text[state.i];
  if (char === '{') return container(state, '}', true);
  if (char === '[') return container(state, ']', false);
  if (char === '"') return string(state);
  const word = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.])/.exec(text.slice(state.i, state.i + 400));
  if (word) { state.i += word[0].length; return undefined; }
  if (state.shortcut && /[,}\]]|undefined/.test(String(char))) return undefined;
  throw new Problem(`${char === "'" ? 'single quotes: strings need "double quotes"' : `unexpected ${show(state)}`}`, state.i);
}

function container(state, close, keyed) {
  const { text } = state;
  const start = state.i++;
  space(state);
  if (text[state.i] === close) { state.i++; return; }
  for (;;) {
    if (state.i >= text.length) throw new Problem(`"${text[start]}" is never closed`, start);
    if (keyed && !(state.shortcut && ',}'.includes(text[state.i]))) {
      if (text[state.i] !== '"') throw new Problem(/[\w$]/.test(text[state.i]) ? 'property name needs "double quotes"' : `expected a property name, found ${show(state)}`, state.i);
      string(state);
      space(state);
      if (text[state.i] === ':') { state.i++; space(state); value(state); } else if (!state.shortcut) throw new Problem(`expected ":" after the property name, found ${show(state)}`, state.i);
    } else value(state);
    space(state);
    if (text[state.i] === ',') {
      const comma = state.i++;
      space(state);
      if (text[state.i] === close) { if (state.sawTrailingComma < 0) state.sawTrailingComma = comma; state.i++; return; }
      continue;
    }
    if (text[state.i] === close) { state.i++; return; }
    if (state.i >= text.length) throw new Problem(`"${text[start]}" is never closed`, start);
    if (state.shortcut) continueAfterShortcut(state);
    else throw new Problem(`expected "," or "${close}", found ${show(state)}`, state.i);
  }
}

// After a "..." the text is no longer JSON, so there is nothing left to prove.
function continueAfterShortcut(state) {
  throw new Problem('has a "..." placeholder', state.i);
}

function string(state) {
  const { text } = state;
  const start = state.i++;
  for (;;) {
    const char = text[state.i];
    if (char === undefined || char === '\n') throw new Problem('string is never closed', start);
    if (char === '"') { state.i++; return; }
    if (char === '\\') {
      const escape = /^\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.exec(text.slice(state.i, state.i + 6));
      if (!escape) throw new Problem('invalid escape in a string (a single backslash must be written as "\\\\")', state.i);
      state.i += escape[0].length;
    } else if (char < ' ') throw new Problem('unescaped control character in a string', state.i);
    else state.i++;
  }
}

// What a documentation block labelled "json" may hold: one or more values, or a fragment of an object.
export function checkJsonBlock(text, options) {
  if (!text.trim()) return { ok: true };
  const whole = checkJson(text, { ...options, several: true });
  if (whole.ok || whole.shortcut) return whole;
  if (/^\s*"(?:[^"\\\n]|\\.)*"\s*:/.test(text)) {
    const fragment = checkJson(`{${text.replace(/,\s*$/, '')}}`, options);
    return fragment.ok || fragment.shortcut ? fragment : { ...fragment, position: Math.max(0, Math.min(fragment.position - 1, text.length)) };
  }
  return whole;
}
