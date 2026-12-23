import "server-only";

import { AlignmentType, Document, HeadingLevel, ImageRun, Packer, PageBreak, Paragraph, TextRun } from "docx";
import { dataUrlToImageBytes, readImageSize, scaleToMaxWidth } from "@/lib/question-format/to-docx";
import type { HandoutDetailDto, QuestionSnapshot } from "@/lib/handouts/types";

/**
 * 讲义 → .docx（Word）。
 *
 * 与打印页口径一致：正文只出题干 + 作答留白，答案与解析统一放到文末「参考答案」，
 * 避免孩子边看答案边做。图片块按 480px 宽等比缩放插入；「分页」块转成分页符。
 */

const MAX_IMAGE_WIDTH_PX = 480;
/** 题卡后留几行作答空间（按题干长度粗调） */
const ANSWER_LINES_SHORT = 2;
const ANSWER_LINES_LONG = 4;

interface AnswerEntry {
    index: number;
    snapshot: QuestionSnapshot;
}

/** 解析题卡块（损坏时返回 null，导出时给占位提示） */
function parseSnapshot(content: string): QuestionSnapshot | null {
    try {
        return JSON.parse(content) as QuestionSnapshot;
    } catch {
        return null;
    }
}

function textBlockParagraphs(content: string): Paragraph[] {
    const paragraphs: Paragraph[] = [];
    for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
            paragraphs.push(new Paragraph({ text: "" }));
            continue;
        }
        const heading = line.match(/^(#{1,3})\s+(.*)$/);
        if (heading) {
            const level = heading[1].length === 1 ? HeadingLevel.HEADING_1 : heading[1].length === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3;
            paragraphs.push(new Paragraph({ heading: level, children: [new TextRun({ text: heading[2], bold: true })] }));
            continue;
        }
        paragraphs.push(new Paragraph({ children: [new TextRun({ text: line })], spacing: { after: 60 } }));
    }
    return paragraphs;
}

/** 讲义 → docx Buffer */
export async function buildHandoutDocx(handout: HandoutDetailDto): Promise<Buffer> {
    const children: Paragraph[] = [];

    // 封面
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: handout.name, bold: true })] }));
    const subtitle = [handout.gradeSemester ?? "", new Date(handout.updatedAt).toLocaleDateString()].filter(Boolean).join("　·　");
    if (subtitle) {
        children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: subtitle, size: 20, color: "666666" })] }));
    }
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "姓名：____________　　得分：__________", size: 20 })] }));
    children.push(new Paragraph({ text: "" }));

    const answers: AnswerEntry[] = [];
    let questionCounter = 0;

    handout.sections.forEach((section, sectionIndex) => {
        if (sectionIndex > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: section.title, bold: true })] }));

        for (const block of section.blocks) {
            if (block.type === "pagebreak") {
                children.push(new Paragraph({ children: [new PageBreak()] }));
                continue;
            }
            if (block.type === "text") {
                children.push(...textBlockParagraphs(block.content));
                continue;
            }
            if (block.type === "image") {
                const image = dataUrlToImageBytes(block.content);
                if (!image) continue;
                const size = readImageSize(image.bytes) ?? { width: image.widthPx, height: image.heightPx };
                const scaled = scaleToMaxWidth(size.width, size.height, MAX_IMAGE_WIDTH_PX);
                children.push(new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new ImageRun({
                        type: image.type,
                        data: image.bytes,
                        transformation: { width: scaled.width, height: scaled.height },
                    })],
                }));
                continue;
            }
            // 题卡
            const snapshot = parseSnapshot(block.content);
            if (!snapshot) {
                children.push(new Paragraph({ children: [new TextRun({ text: "（题卡数据缺失）", color: "999999" })] }));
                continue;
            }
            questionCounter += 1;
            if (snapshot.answer || snapshot.analysis) answers.push({ index: questionCounter, snapshot });
            const stemLines = snapshot.stem.split(/\r?\n/).filter((line) => line.trim().length > 0);
            stemLines.forEach((line, lineIndex) => {
                children.push(new Paragraph({
                    children: [new TextRun({ text: lineIndex === 0 ? `${questionCounter}. ${line}` : line })],
                    spacing: { after: 40 },
                }));
            });
            const blankLines = snapshot.stem.length > 120 ? ANSWER_LINES_LONG : ANSWER_LINES_SHORT;
            for (let index = 0; index < blankLines; index++) children.push(new Paragraph({ text: "" }));
        }
    });

    // 参考答案
    if (answers.length > 0) {
        children.push(new Paragraph({ children: [new PageBreak()] }));
        children.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: "参考答案", bold: true })] }));
        for (const { index, snapshot } of answers) {
            const text = [snapshot.answer ?? "", snapshot.analysis ? `【解析】${snapshot.analysis}` : ""].filter(Boolean).join(" ");
            children.push(new Paragraph({ children: [new TextRun({ text: `${index}. ${text}` })], spacing: { after: 60 } }));
        }
    }

    const doc = new Document({
        creator: "AI全科侦探",
        title: handout.name,
        sections: [{ properties: { page: { margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children }],
    });
    return Packer.toBuffer(doc);
}