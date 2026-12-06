/* Lightweight multi-language syntax highlighter (tokenizes the whole text so multi-line strings/comments work). */
import { esc } from "./dom.js";

const KW = {
  python: "and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case None True False self",
  javascript: "async await break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield null undefined true false require module",
  java: "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for if implements import instanceof int interface long native new package private protected public return short static super switch synchronized this throw throws try void volatile while null true false var record",
  go: "break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false err",
  php: "abstract and array as break case catch class clone const continue declare default do echo else elseif empty extends final for foreach function global if implements include instanceof interface isset list namespace new or print private protected public require return static switch throw try unset use var while null true false",
  ruby: "alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield puts require",
  sql: "select from where insert into values update set delete join left right inner outer on group by order having limit offset and or not null as create table drop alter index primary key",
};
KW.typescript = KW.javascript + " interface type enum implements declare readonly public private protected namespace keyof as any string number boolean never unknown";
KW.kotlin = KW.java + " fun val when is object data sealed override open internal suspend";
KW.csharp = KW.java + " namespace using string bool async await var get set readonly override virtual";
KW.c = KW.java + " struct typedef unsigned signed sizeof include define";
KW.cpp = KW.c + " std auto template typename namespace using";
KW.rust = "as async await break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while";
KW.swift = "class struct enum protocol extension func var let if else guard return import for in while switch case default break continue true false nil self init throws try catch";
KW.shell = "if then else elif fi for in do done while case esac function return export local echo";

const sets = {};
const kwSet = (lang) => (sets[lang] ||= new Set((KW[lang] || KW.javascript).split(" ").map((w) => (lang === "sql" ? w : w))));

function tokenRegex(lang) {
  const hashComment = ["python", "ruby", "shell"].includes(lang) || lang === "php";
  const parts = [
    lang === "python" ? String.raw`(?<str3>[rRbBuUfF]{0,2}("""[\s\S]*?(?:"""|$(?![\s\S]))|'''[\s\S]*?(?:'''|$(?![\s\S]))))` : null,
    lang === "sql" ? String.raw`(?<com>--[^\n]*)` : null,
    lang !== "python" && lang !== "ruby" && lang !== "shell" ? String.raw`(?<bcom>/\*[\s\S]*?(?:\*/|$(?![\s\S])))` : null,
    lang !== "python" && lang !== "ruby" && lang !== "shell" && lang !== "sql" ? String.raw`(?<lcom>//[^\n]*)` : null,
    hashComment ? String.raw`(?<hcom>#[^\n]*)` : null,
    String.raw`(?<str>[rRbBfF]?"(?:\\.|[^"\\\n])*"?|[rRbBfF]?'(?:\\.|[^'\\\n])*'?)`,
    ["javascript", "typescript"].includes(lang) ? "(?<tpl>`(?:\\\\.|[^`\\\\])*`?)" : null,
    lang === "go" ? "(?<raw>`[^`]*`?)" : null,
    String.raw`(?<num>\b(?:0[xX][\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b)`,
    String.raw`(?<deco>@[A-Za-z_][\w.]*)`,
    String.raw`(?<id>[A-Za-z_$][\w$]*)`,
    String.raw`(?<punct>[{}()[\];,.:<>=+\-*/%!&|^~?]+)`,
  ].filter(Boolean);
  return new RegExp(parts.join("|"), "g");
}

const cache = {};
export function highlight(code, lang = "text") {
  if (!code) return "";
  if (lang === "text" || lang === "html") return esc(code);
  const re = (cache[lang] ||= tokenRegex(lang));
  re.lastIndex = 0;
  const kws = kwSet(lang);
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    if (m.index > last) out += esc(code.slice(last, m.index));
    const g = m.groups;
    const text = m[0];
    let cls = null;
    if (g.str3 || g.str || g.tpl || g.raw) cls = "tok-str";
    else if (g.com || g.bcom || g.lcom || g.hcom) cls = "tok-com";
    else if (g.num) cls = "tok-num";
    else if (g.deco) cls = "tok-type";
    else if (g.id) {
      const word = lang === "sql" ? text.toLowerCase() : text;
      if (kws.has(word)) cls = "tok-kw";
      else if (code[re.lastIndex] === "(") cls = "tok-fn";
      else if (/^[A-Z][a-z]/.test(text)) cls = "tok-type";
    } else if (g.punct) cls = "tok-punct";
    out += cls ? `<span class="${cls}">${esc(text)}</span>` : esc(text);
    last = re.lastIndex;
    if (text.length === 0) re.lastIndex++;
  }
  if (last < code.length) out += esc(code.slice(last));
  return out;
}
