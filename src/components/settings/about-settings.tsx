"use client";

import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { AndroidAppSetting } from "@/components/settings/android-app-setting";
import { useLanguage } from "@/contexts/LanguageContext";

/** 关于：版本号、安卓 App 与项目链接 */
export function AboutSettings() {
    const { t } = useLanguage();
    const [version, setVersion] = useState("");

    useEffect(() => {
        fetch("/api/version")
            .then((res) => res.json())
            .then((data) => setVersion(data.version))
            .catch(() => {});
    }, []);

    return (
        <div className="flex flex-col items-center justify-center space-y-6 py-8 text-center bg-muted/30 rounded-lg border">
            <div className="space-y-2">
                <h3 className="text-2xl font-bold">{t.app?.title || "Smart Error Notebook"}</h3>
                <p className="text-muted-foreground">
                    {t.settings?.about?.desc || "AI-powered learning assistant"}
                </p>
            </div>

            <div className="flex items-center space-x-2 text-sm text-muted-foreground border px-4 py-2 rounded-full bg-background">
                <Info className="h-4 w-4" />
                <span>{t.settings?.about?.version || "Version"}: v{version || "unknown"}</span>
            </div>

            <AndroidAppSetting />

            <p className="text-xs text-muted-foreground mt-8">
                {t.settings?.about?.copyright || "© 2026 AI全科侦探 KnowDetect · MIT License"}
            </p>
        </div>
    );
}
