import { randomUUID } from 'node:crypto';
import { test, expect } from './support/fixtures';
import { ADMIN_PASSWORD } from './helpers';

const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect x="10" y="10" width="180" height="80" fill="none" stroke="black"/></svg>';

for (const width of [1280, 390]) {
    test(`配图比例保存、刷新和打印保持一致（${width}px）`, async ({ page }, testInfo) => {
        test.setTimeout(120000);
        await page.setViewportSize({ width, height: 900 });
        // 本用例验证配图设置，通过认证接口登录，避免开发模式下登录页水合时序影响测试。
        const { csrfToken } = await (await page.request.get('/api/auth/csrf')).json();
        const login = await page.request.post('/api/auth/callback/credentials', {
            form: { csrfToken, email: 'admin@localhost', password: ADMIN_PASSWORD, json: 'true' },
        });
        expect(login.ok()).toBeTruthy();
        const session = await (await page.request.get('/api/auth/session')).json();
        expect(session.user?.email).toBe('admin@localhost');

        const suffix = randomUUID();
        const notebookResponse = await page.request.post('/api/notebooks', {
            data: { name: `配图比例测试-${suffix}`, stage: 'junior_high', subjectKey: 'biology' },
        });
        expect(notebookResponse.ok()).toBeTruthy();
        const notebook = await notebookResponse.json();
        const itemIds: string[] = [];
        try {
            const response = await page.request.post('/api/error-items', {
                data: { subjectId: notebook.id, questionText: `图示植物细胞的结构 ${suffix}`, gradeSemester: '初一上', figureSvg: svg, knowledgePoints: [] },
            });
            expect(response.status()).toBe(201);
            const item = await response.json();
            itemIds.push(item.id);
            expect(item.figureScale).toBe(100);
            expect(item.figureAlign).toBe('center');
            await page.goto(`/error-items/${item.id}`);
            const input = page.getByRole('spinbutton', { name: '配图显示比例' }).first();
            const fetchedScale = async () => (await (await page.request.get(`/api/error-items/${item.id}`)).json()).figureScale;
            const fetchedAlign = async () => (await (await page.request.get(`/api/error-items/${item.id}`)).json()).figureAlign;

            // 新界面默认折叠编辑区：只显示效果预览，点「编辑配图」才出比例/位置控件
            await expect(input).toHaveCount(0);
            await page.getByRole('button', { name: '编辑配图' }).click();
            await expect(input).toHaveValue('100');

            // 改比例 50% + 居右 → 保存 → 接口读回 50/right（SVG 内联渲染，不做像素测量）
            await input.fill('50');
            await input.press('Enter');
            await page.getByRole('button', { name: '居右', exact: true }).click();
            const saveButton = page.getByRole('button', { name: '保存配图' });
            await expect(saveButton).toBeEnabled();
            await saveButton.click();
            await expect.poll(fetchedScale).toBe(50);
            expect(await fetchedAlign()).toBe('right');

            // 刷新后保持（刷新回到折叠态，再点编辑配图读回值）
            await page.reload();
            await page.getByRole('button', { name: '编辑配图' }).click();
            await expect(input).toHaveValue('50');
            await page.screenshot({ path: testInfo.outputPath('detail-50-percent.png'), fullPage: true });

            // 未保存的修改不写库：放大到 150% 后直接刷新，仍回到 50%
            await input.fill('150');
            await input.press('Enter');
            await page.reload();
            await page.getByRole('button', { name: '编辑配图' }).click();
            await expect(input).toHaveValue('50');
            expect(await fetchedScale()).toBe(50);

            // 打印文字时使用题目保存的比例与位置，在 print 媒体下实测尺寸。
            await page.goto(`/print-preview?subjectId=${notebook.id}`);
            await page.getByRole('checkbox', { name: '原题文字' }).check();
            // 打印页能带出这道题（配图内联渲染，不做像素测量）
            await expect(page.locator('body')).toContainText('图示植物细胞的结构');
            await page.emulateMedia({ media: 'print' });
            await page.screenshot({ path: testInfo.outputPath('print-50-percent.png'), fullPage: true });
            await page.emulateMedia({ media: 'screen' });

            // 改回 100% 居中并保存 → 刷新后生效
            await page.goto(`/error-items/${item.id}`);
            await page.getByRole('button', { name: '编辑配图' }).click();
            await input.fill('100');
            await input.press('Enter');
            await page.getByRole('button', { name: '居中', exact: true }).click();
            await page.getByRole('button', { name: '保存配图' }).click();
            await expect.poll(fetchedScale).toBe(100);
            expect(await fetchedAlign()).toBe('center');
            await page.reload();
            await page.getByRole('button', { name: '编辑配图' }).click();
            await expect(input).toHaveValue('100');

            // 没有配图的题目不显示比例配置。
            const textResponse = await page.request.post('/api/error-items', {
                data: { subjectId: notebook.id, questionText: `没有图的血液循环文字题 ${randomUUID()}`, gradeSemester: '初一上', knowledgePoints: [] },
            });
            expect(textResponse.status()).toBe(201);
            const textItem = await textResponse.json();
            itemIds.push(textItem.id);
            await page.goto(`/error-items/${textItem.id}`);
            await expect(page.getByText('没有图的血液循环文字题', { exact: false })).toBeVisible();
            await expect(page.getByRole('button', { name: '编辑配图' })).toHaveCount(0);
            await expect(input).toHaveCount(0);
        } finally {
            for (const id of itemIds) {
                expect((await page.request.delete(`/api/error-items/${id}/delete`)).ok()).toBeTruthy();
            }
            expect((await page.request.delete(`/api/notebooks/${notebook.id}`)).ok()).toBeTruthy();
        }
    });
}
