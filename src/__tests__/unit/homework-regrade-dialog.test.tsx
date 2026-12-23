import { act } from "react";
import { createRoot } from "react-dom/client";
import type { Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeworkRegradeDialog } from "@/components/homework/homework-regrade-dialog";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    document.body.innerHTML = "";
});

const findButton = (text: string) => {
    const buttons = Array.from(document.body.querySelectorAll("button"));
    return buttons.find((button) => (button.textContent ?? "").includes(text)) ?? null;
};

/** 重新批改弹窗：当前页 / 全部页 两个入口，点击传出对应页序号数组 */
describe("HomeworkRegradeDialog", () => {
    it("当前页与全部页各自传出正确的页序号数组，并写明影响面", async () => {
        const onRegrade = vi.fn();
        const onClose = vi.fn();
        await act(async () => {
            root.render(
                <HomeworkRegradeDialog open currentPage={1} pageCount={3} regrading={false} onClose={onClose} onRegrade={onRegrade} />,
            );
        });

        expect(document.body.textContent).toContain("已确认入库的错题不受影响");

        const current = findButton("当前页（第 2 页）");
        const all = findButton("全部 3 页");
        expect(current).not.toBeNull();
        expect(all).not.toBeNull();

        await act(async () => {
            current!.click();
        });
        expect(onRegrade).toHaveBeenLastCalledWith([1]);

        await act(async () => {
            all!.click();
        });
        expect(onRegrade).toHaveBeenLastCalledWith([0, 1, 2]);
    });

    it("只有一页时不出现「全部页」入口", async () => {
        await act(async () => {
            root.render(
                <HomeworkRegradeDialog open currentPage={0} pageCount={1} regrading={false} onClose={vi.fn()} onRegrade={vi.fn()} />,
            );
        });
        expect(findButton("当前页（第 1 页）")).not.toBeNull();
        expect(findButton("全部")).toBeNull();
    });

    it("批改中两个入口都禁用（避免重复提交）", async () => {
        await act(async () => {
            root.render(
                <HomeworkRegradeDialog open currentPage={0} pageCount={2} regrading onClose={vi.fn()} onRegrade={vi.fn()} />,
            );
        });
        const current = findButton("当前页（第 1 页）") as HTMLButtonElement | null;
        const all = findButton("全部 2 页") as HTMLButtonElement | null;
        expect(current?.disabled).toBe(true);
        expect(all?.disabled).toBe(true);
    });
});
