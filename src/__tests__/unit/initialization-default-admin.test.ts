import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    count: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    readInitialAdmin: vi.fn(),
    removeInitialAdmin: vi.fn(),
    ensureSetupToken: vi.fn(),
    removeSetupToken: vi.fn(),
    acceptEula: vi.fn(),
    recordEvent: vi.fn(),
    hash: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
    prisma: { user: { count: mocks.count, findUnique: mocks.findUnique, create: mocks.create } },
}));
vi.mock("@/lib/initial-admin", () => ({
    readInitialAdmin: mocks.readInitialAdmin,
    removeInitialAdmin: mocks.removeInitialAdmin,
}));
vi.mock("@/lib/setup-token", () => ({
    ensureSetupToken: mocks.ensureSetupToken,
    removeSetupToken: mocks.removeSetupToken,
}));
vi.mock("@/lib/eula/server", () => ({ acceptEula: mocks.acceptEula }));
vi.mock("@/lib/telemetry/server", () => ({ recordEvent: mocks.recordEvent }));
vi.mock("bcryptjs", () => ({ hash: mocks.hash }));
vi.mock("@/lib/logger", () => ({
    createLogger: vi.fn(() => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() })),
}));

import { announceSetupLink } from "@/lib/initialization";

describe("announceSetupLink 默认管理员", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.readInitialAdmin.mockReturnValue(null);
        mocks.hash.mockResolvedValue("hashed-admin");
        mocks.acceptEula.mockResolvedValue(undefined);
        mocks.recordEvent.mockResolvedValue(undefined);
    });

    it("全新安装自动创建 admin / admin 管理员", async () => {
        mocks.count.mockResolvedValue(0);
        mocks.findUnique.mockResolvedValue(null);
        mocks.create.mockResolvedValue({ id: "u1", email: "admin@localhost" });

        await announceSetupLink();

        expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({
            data: expect.objectContaining({
                email: "admin@localhost",
                name: "Admin",
                role: "admin",
                isActive: true,
                password: "hashed-admin",
            }),
            select: { id: true, email: true },
        }));
        expect(mocks.hash).toHaveBeenCalledWith("admin", 12);
        expect(mocks.removeSetupToken).toHaveBeenCalled();
        expect(mocks.ensureSetupToken).not.toHaveBeenCalled();
    });

    it("已有管理员时不创建默认管理员", async () => {
        mocks.count.mockResolvedValue(1);

        await announceSetupLink();

        expect(mocks.create).not.toHaveBeenCalled();
        expect(mocks.removeSetupToken).toHaveBeenCalled();
        expect(mocks.removeInitialAdmin).toHaveBeenCalled();
    });
});
