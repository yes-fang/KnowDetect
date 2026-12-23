import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { StructuredQuestion } from '@/components/question/structured-question';
import { sizeBlanksByAnswer } from '@/lib/question/answer-blanks';

const data = JSON.parse(readFileSync('/path/to/knowdetect-src/.a-group.json', 'utf8')) as Record<
    string,
    { shortId: string; questionText: string; answerText: string; sub: string }
>;

describe('A 组回归（改成用例长期守住）', () => {
    it('Ca9SUw：<u> 是真实下划线标签，不裸露符号', () => {
        const item = data.Ca9SUw;
        const html = renderToStaticMarkup(
            <StructuredQuestion text={sizeBlanksByAnswer(item.questionText, item.answerText)} subject={item.sub} />,
        );
        expect(html).toMatch(/<u[ >]/);
        expect(html).not.toContain('&lt;u&gt;');
    });

    it('bxjkqz：图注行不进题干', () => {
        const item = data.bxjkqz;
        const html = renderToStaticMarkup(
            <StructuredQuestion text={sizeBlanksByAnswer(item.questionText, item.answerText)} subject={item.sub} />,
        );
        expect(html).not.toContain('图示');
    });

    it('boP9Mr：阅读文首标题居中', () => {
        const item = data.boP9Mr;
        const html = renderToStaticMarkup(
            <StructuredQuestion text={sizeBlanksByAnswer(item.questionText, item.answerText)} subject={item.sub} />,
        );
        expect(html).toContain('text-center');
    });

    it('KPCcCd：长选项不与题干挤一行，且分栏渲染', () => {
        const item = data.KPCcCd;
        const html = renderToStaticMarkup(
            <StructuredQuestion text={sizeBlanksByAnswer(item.questionText, item.answerText)} subject={item.sub} />,
        );
        // 2026-12-15：长选项改走 OptionGrid（<ul><li>，实测宽度分栏，不再用 150px max-content 网格）
        expect(html).toContain('<li');
        expect(html).toContain('buy some books');
        expect(html).toContain('read together');
        expect(html).not.toContain('max-content');
    });
});