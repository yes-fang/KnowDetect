import React from 'react';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { prepareMarkdownMath } from '@/lib/markdown-math';

/**
 * 英语题「画线部分」用 <u>…</u> 标记，但直接引入原始 HTML 渲染（rehype-raw）会带来
 * XSS 面，且与当前 parse5 版本不兼容。这里改成把它转成 Markdown 链接 `[...](u:)`，
 * 由下面的 a 渲染器识别 href === 'u:' 后输出 <u>，纯 Markdown 管道，无额外依赖。
 */
function encodeUnderlineMarkup(content: string): string {
    return content.replace(/<u\s*>([\s\S]*?)<\/u\s*>/gi, (whole, inner: string) => {
        // 跨行的画线不转换（Markdown 链接不能跨段），保持原样
        if (inner.includes('\n')) return whole;
        return `[${inner}](#u)`;
    });
}

/** 纯英文单词（字母开头，可含字母/数字/空格/连字符/撇号），用于判断 \underline{…} 是不是英语画线单词 */
const UNDERLINE_PLAIN_WORD = /^[A-Za-z][A-Za-z0-9 .'’\-]*$/;

/**
 * 英语画线单词有时被存成 LaTeX 的 $\underline{child}$ / \underline{child}（如 DOCX 导入），
 * 交给 KaTeX 会按数学框渲染，下划线偏短、错位。这里把「内容是纯英文单词」的 \underline{…}
 * 统一转成 <u>…</u>，走下面的 <u> 下划线管道；真正的数学下划线（如 \underline{434}、\underline{\qquad}）保持原样。
 */
function normalizeUnderlineWords(content: string): string {
    // ① 整段 $\underline{word}$（数学定界符内只有一个下划线命令）
    let out = content.replace(/\$\s*\\underline\s*\{([^{}]*)\}\s*\$/g, (whole, inner: string) => {
        const word = inner.trim();
        return UNDERLINE_PLAIN_WORD.test(word) ? `<u>${word}</u>` : whole;
    });
    // ② 剩下的裸 \underline{word}（不在 $…$ 内）：先把已有数学片段遮住，避免误伤 $a+\underline{b}$
    const kept: string[] = [];
    out = out.replace(/\$[^$\n]*\$/g, (m) => {
        kept.push(m);
        return `@@U${kept.length - 1}@@`;
    });
    out = out.replace(/\\underline\s*\{([^{}]*)\}/g, (whole, inner: string) => {
        const word = inner.trim();
        return UNDERLINE_PLAIN_WORD.test(word) ? `<u>${word}</u>` : whole;
    });
    out = out.replace(/@@U(\d+)@@/g, (_match, index: string) => kept[Number(index)] ?? _match);
    return out;
}

/** 由下划线组成的分隔线（如 ____）：题目中的作答横线，而非 --- / *** 分隔线 */
function isWritingLine(source: string): boolean {
    return /^_[_ \t]*$/.test(source.trim());
}

/** ```grid 围栏：按列对齐的知识清单网格（易错读音/形近字/词语书写等，列宽取该列最宽项） */
function GridBlock({ text }: { text: string }) {
    const rows = text
        .split(/\r?\n/)
        .map((line) => line.split("|").map((cell) => cell.trim()))
        .filter((cells) => cells.some(Boolean));
    if (rows.length === 0) return null;
    const cols = Math.max(...rows.map((r) => r.length));
    return (
        <div
            className="my-2 grid overflow-x-auto pr-4 text-[inherit] leading-relaxed"
            style={{
                gridTemplateColumns: `repeat(${cols}, max-content)`,
                columnGap: "2.5rem",
                rowGap: "0.55rem",
            }}
        >
            {rows.flatMap((cells, r) =>
                Array.from({ length: cols }, (_, c) => {
                    const cell = cells[c] ?? "";
                    const parts = cell.split(/([（(][^）)]+[）)])/g);
                    return (
                        <span key={`${r}-${c}`} className="whitespace-nowrap font-medium">
                            {parts.map((part, i) =>
                                /^[（(][^）)]+[）)]$/.test(part) ? (
                                    <span key={i} className="text-[0.78em] font-normal text-muted-foreground">
                                        {part}
                                    </span>
                                ) : (
                                    <span key={i}>{part}</span>
                                ),
                            )}
                        </span>
                    );
                }),
            )}
        </div>
    );
}

interface MarkdownRendererProps {
    content?: string | null;
    className?: string;
}

export function MarkdownRenderer({ content, className = '' }: MarkdownRendererProps) {
    // 公式片段先保护起来，只整理公式以外的文字（见 markdown-math.ts）
    const processedContent = encodeUnderlineMarkup(normalizeUnderlineWords(prepareMarkdownMath(content)));

    return (
        <div className={`markdown-content overflow-x-auto print:overflow-visible min-w-0 ${className}`}>
            <ReactMarkdown
                remarkPlugins={[remarkMath, remarkGfm]}
                urlTransform={(url) => (url === '#u' || url === '#center' ? url : defaultUrlTransform(url))}
                rehypePlugins={[rehypeKatex]}
                components={{
                    // 自定义样式
                    h1: ({ node, ...props }) => <h1 className="text-2xl font-bold mt-6 mb-4" {...props} />,
                    h2: ({ node, ...props }) => <h2 className="text-xl font-bold mt-7 mb-3 pb-1.5 border-b-2 border-primary/40" {...props} />,
                    h3: ({ node, ...props }) => <h3 className="text-lg font-bold mt-5 mb-2 pl-2 border-l-4 border-primary" {...props} />,
                    p: ({ node, children, ...props }) => {
                        // 整行只有横线 = 书写区：渲染成满宽横线，宽度跟题目正文一致
                        // （固定字符数会显得比题目短，用户 2026-11-20 反馈 qjaDZd）
                        const text = Array.isArray(children)
                            ? children.filter((child) => typeof child === "string").join("")
                            : typeof children === "string"
                              ? children
                              : "";
                        if (text && /^＿{6,}$/.test(text.trim())) {
                            return <div className="my-1.5 h-7 w-full border-b border-slate-400" />;
                        }
                        // 长选项（整句）缩进 3~4 个字符：否则 A./B. 与题干顶在同一竖线上，
                        // 看起来"从最前面开始排"（用户 2026-11-21 kRS7VR）。判据用原文，
                        // 避免公式被渲染成节点后取不到文字。
                        const start = node?.position?.start.offset;
                        const end = node?.position?.end.offset;
                        const raw = typeof start === "number" && typeof end === "number"
                            ? processedContent.slice(start, end)
                            : "";
                        const plain = raw.replace(/\$[^$]*\$/g, "公式").trim();
                        const isLongOption = /^[A-D][.．、)）]\s*\S/.test(plain) && plain.replace(/\s+/g, "").length > 20;
                        return (
                            <p
                                className={`mb-3 leading-relaxed [text-wrap:pretty]${isLongOption ? " pl-[3.5ch]" : ""}`}
                                {...props}
                            >
                                {children}
                            </p>
                        );
                    },
                    ul: ({ node, ...props }) => <ul className="list-disc list-inside mb-3 space-y-1" {...props} />,
                    ol: ({ node, ...props }) => <ol className="list-decimal list-inside mb-3 space-y-1" {...props} />,
                    li: ({ node, ...props }) => <li className="ml-4 [&>p]:inline [&>p]:mb-0" {...props} />,
                    blockquote: ({ node, ...props }) => (
                        <blockquote className="border-l-4 border-primary pl-4 italic my-4 text-muted-foreground" {...props} />
                    ),
                    // react-markdown 10 不再传 inline：code 统一按行内样式，代码块样式由 pre 提供并重置内部 code
                    code: ({ node, className, ...props }) => (
                        <code className={`bg-muted px-1.5 py-0.5 rounded text-sm font-mono ${className ?? ''}`} {...props} />
                    ),
                    pre: ({ node, children, ...props }) => {
                        const codeNode = node?.children?.[0] as
                            | { properties?: { className?: unknown }; children?: { value?: string }[] }
                            | undefined;
                        const cls = Array.isArray(codeNode?.properties?.className) ? (codeNode?.properties?.className as string[]) : [];
                        if (cls.includes("language-grid")) {
                            const text = (codeNode?.children ?? []).map((c) => c.value ?? "").join("");
                            return <GridBlock text={text} />;
                        }
                        return (
                            <pre className="bg-muted p-4 rounded-lg overflow-x-auto my-3 font-mono text-sm [&>code]:bg-transparent [&>code]:p-0 [&>code]:rounded-none" {...props}>
                                {children}
                            </pre>
                        );
                    },
                    table: ({ node, ...props }) => (
                        <div className="overflow-x-auto my-4">
                            <table className="w-auto max-w-full border-collapse border border-border text-sm" {...props} />
                        </div>
                    ),
                    /* keep-all：中文不在字间断行。打印是 A4 窄页，表格被压时
                       「吸入人体的空气」这类短标签会逐字竖排、把表格撑变形
                       （GVE55F，用户 2026-11-28）。keep-all 让它整词不折。 */
                    th: ({ node, ...props }) => (
                        <th
                            className="border border-border px-4 py-2 bg-muted font-semibold text-left [word-break:keep-all]"
                            {...props}
                        />
                    ),
                    td: ({ node, ...props }) => (
                        <td className="border border-border px-4 py-2 [word-break:keep-all]" {...props} />
                    ),
                    // 单独成行的 ____ 在 Markdown 中是分隔线，题目里实为作答横线：上方留出书写高度，并加深线条便于打印
                    hr: ({ node, ...props }) => {
                        const start = node?.position?.start.offset;
                        const end = node?.position?.end.offset;
                        const source = typeof start === 'number' && typeof end === 'number'
                            ? processedContent.slice(start, end)
                            : '';
                        return isWritingLine(source)
                            ? <hr className="writing-line mt-10 mb-4 border-0 border-t border-foreground/70" {...props} />
                            : <hr className="my-4 border-border" {...props} />;
                    },
                    strong: ({ node, ...props }) => <strong className="font-bold" {...props} />,
                    // 英语题画线部分（由 <u>…</u> 转来的 `[...](u:)`）：加粗下划线，打印也看得清
                    a: ({ node, href, children, ...props }) => {
                        if (href === '#u') {
                            return <u className="underline decoration-2 underline-offset-2">{children}</u>;
                        }
                        // 居中标题：题干里「靠空格居中」的标题（阅读题篇名等）走这里
                        if (href === '#center') {
                            return <span className="block text-center font-semibold">{children}</span>;
                        }
                        return <a href={href} className="text-primary underline underline-offset-2" {...props}>{children}</a>;
                    },
                    em: ({ node, ...props }) => <em className="italic" {...props} />,
                }}
            >
                {processedContent}
            </ReactMarkdown>
        </div>
    );
}
