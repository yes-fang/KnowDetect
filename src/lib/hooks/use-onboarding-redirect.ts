"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { apiClient } from "@/lib/api-client";
import { frontendLogger } from "@/lib/frontend-logger";

/** 登录用户未完成首次引导时，主界面强制跳转到 /onboarding */
export function useOnboardingRedirect(enabled: boolean) {
    const router = useRouter();
    const pathname = usePathname();
    const checked = useRef(false);

    useEffect(() => {
        if (!enabled || checked.current) return;
        checked.current = true;
        apiClient.get<{ completed: boolean }>("/api/onboarding")
            .then((data) => {
                if (!data.completed && pathname !== "/onboarding") {
                    router.replace("/onboarding");
                }
            })
            .catch((error) => frontendLogger.warn("[Onboarding]", "Failed to check onboarding status", { error }));
    }, [enabled, pathname, router]);
}
