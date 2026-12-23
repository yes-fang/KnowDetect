"use client";

/**
 * 拍照批改 v1（作业帮式取景）：
 * - 安全上下文（HTTPS / localhost）：自定义取景框 + 三分网格 + 四角对齐框 + 快门 + 闪光灯 + 连拍多页
 * - 非安全上下文（手机访问局域网 http://192.168.x.x）：浏览器禁用 getUserMedia，
 *   自动降级为系统相机（input capture="environment"），一样是「拍完即传」
 *
 * 为什么必须双路：navigator.mediaDevices 只在 secure context 存在，
 * 而家里的手机访问的是 http 内网地址，直接写 getUserMedia 会整页报错。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, Trash2, X, Zap, ZapOff } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface HomeworkCameraCaptureProps {
    open: boolean;
    onClose: () => void;
    /** 拍完/选完的照片，交给上传链路 */
    onDone: (files: File[]) => void;
}

type CameraError = "insecure" | "denied" | "nodevice" | "failed" | null;

interface Shot {
    file: File;
    url: string;
}

export function HomeworkCameraCapture({ open, onClose, onDone }: HomeworkCameraCaptureProps) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const shotsRef = useRef<Shot[]>([]);
    const [shots, setShots] = useState<Shot[]>([]);
    const [error, setError] = useState<CameraError>(null);
    const [ready, setReady] = useState(false);
    const [torchOn, setTorchOn] = useState(false);
    const [torchSupported, setTorchSupported] = useState(false);
    const [flash, setFlash] = useState(false);

    const fallbackRef = useRef<HTMLInputElement | null>(null);
    const albumRef = useRef<HTMLInputElement | null>(null);

    const stopStream = useCallback(() => {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
    }, []);

    // 打开时启动摄像头；关闭/卸载时释放
    useEffect(() => {
        if (!open) return;
        let cancelled = false;

        const start = async () => {
            // 局域网 http 下 mediaDevices 直接不存在，先判安全上下文再判能力
            if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
                setError("insecure");
                return;
            }
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: { ideal: "environment" },
                        width: { ideal: 1920 },
                        height: { ideal: 1440 },
                    },
                    audio: false,
                });
                if (cancelled) {
                    stream.getTracks().forEach((track) => track.stop());
                    return;
                }
                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    await videoRef.current.play().catch(() => undefined);
                }
                const track = stream.getVideoTracks()[0];
                const caps = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
                setTorchSupported(Boolean(caps.torch));
                setReady(true);
            } catch (err) {
                const name = (err as { name?: string })?.name ?? "";
                if (name === "NotAllowedError" || name === "SecurityError") setError("denied");
                else if (name === "NotFoundError" || name === "OverconstrainedError") setError("nodevice");
                else setError("failed");
            }
        };

        void start();
        return () => {
            cancelled = true;
            stopStream();
            setReady(false);
            setTorchOn(false);
            setTorchSupported(false);
        };
    }, [open, stopStream]);

    // 卸载时释放缩略图 objectURL
    useEffect(() => {
        shotsRef.current = shots;
    }, [shots]);
    useEffect(() => () => shotsRef.current.forEach((shot) => URL.revokeObjectURL(shot.url)), []);

    const toggleTorch = async () => {
        const track = streamRef.current?.getVideoTracks()[0];
        if (!track) return;
        const next = !torchOn;
        try {
            await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
            setTorchOn(next);
        } catch {
            setTorchSupported(false);
        }
    };

    const capture = () => {
        const video = videoRef.current;
        if (!video || !video.videoWidth) return;
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(
            (blob) => {
                if (!blob) return;
                const file = new File([blob], `homework-${Date.now()}.jpg`, { type: "image/jpeg" });
                setShots((prev) => [...prev, { file, url: URL.createObjectURL(blob) }]);
                setFlash(true);
                window.setTimeout(() => setFlash(false), 180);
            },
            "image/jpeg",
            0.92,
        );
    };

    const removeShot = (index: number) => {
        setShots((prev) => {
            const target = prev[index];
            if (target) URL.revokeObjectURL(target.url);
            return prev.filter((_, i) => i !== index);
        });
    };

    /** 追加照片到待传列表（拍照/相册统一走这里，不再拍一张就上传） */
    const appendShots = (files: File[]) => {
        if (files.length === 0) return;
        setShots((prev) => [...prev, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))]);
    };

    const finish = (files: File[]) => {
        if (files.length === 0) return;
        onDone(files);
        setShots((prev) => {
            prev.forEach((shot) => URL.revokeObjectURL(shot.url));
            return [];
        });
        onClose();
    };

    if (!open) return null;

    const hint = error
        ? null
        : "把整页作业放进取景框，尽量拍正、别留桌面";

    return (
        <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
            {/* 顶栏 */}
            <div className="flex items-center justify-between px-4 py-3">
                <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10" aria-label="关闭">
                    <X className="h-5 w-5" />
                </button>
                <span className="text-sm font-medium">拍照批改</span>
                <span className="w-9 text-right text-xs text-white/70">{shots.length > 0 ? `${shots.length} 张` : ""}</span>
            </div>

            {/* 取景区 / 降级提示 */}
            <div className="relative flex-1 overflow-hidden">
                {error ? (
                    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 text-center">
                        <Camera className="h-10 w-10 text-white/60" />
                        <p className="text-sm text-white/85">
                            {error === "insecure"
                                ? "当前是局域网 http 地址，浏览器不允许网页直接调摄像头，改用系统相机拍照（效果一样）"
                                : error === "denied"
                                  ? "相机权限被拒绝。请在浏览器设置里允许本站使用相机，或用下面的系统相机"
                                  : error === "nodevice"
                                    ? "没有找到可用的摄像头，用系统相机拍照吧"
                                    : "摄像头启动失败，用系统相机拍照吧"}
                        </p>
                        <div className="mt-2 flex flex-col gap-2">
                            <Button size="sm" onClick={() => fallbackRef.current?.click()}>
                                <Camera className="mr-1.5 h-4 w-4" />
                                {shots.length > 0 ? "继续拍（系统相机）" : "用系统相机拍"}
                            </Button>
                            <Button size="sm" variant="secondary" onClick={() => albumRef.current?.click()}>
                                <ImagePlus className="mr-1.5 h-4 w-4" />
                                从相册选（可多选）
                            </Button>
                            {shots.length > 0 && (
                                <p className="pt-1 text-xs text-white/70">
                                    已选 {shots.length} 张，可继续拍/选，好了点下方「完成」一起上传
                                </p>
                            )}
                        </div>
                    </div>
                ) : (
                    <>
                        {/* 实时取景，无音轨、不需要字幕 */}
                        <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-contain" />
                        {!ready && (
                            <div className="absolute inset-0 flex items-center justify-center">
                                <Loader2 className="h-6 w-6 animate-spin text-white/70" />
                            </div>
                        )}
                        {/* 三分网格 */}
                        <div className="pointer-events-none absolute inset-0">
                            <div className="absolute inset-y-0 left-1/3 w-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,.6)]" />
                            <div className="absolute inset-y-0 left-2/3 w-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,.6)]" />
                            <div className="absolute inset-x-0 top-1/3 h-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,.6)]" />
                            <div className="absolute inset-x-0 top-2/3 h-px bg-white/45 shadow-[0_0_2px_rgba(0,0,0,.6)]" />
                            {/* 四角对齐框 */}
                            <div className="absolute inset-[8%] rounded-lg">
                                <span className="absolute left-0 top-0 h-6 w-6 rounded-tl-lg border-l-2 border-t-2 border-white/70" />
                                <span className="absolute right-0 top-0 h-6 w-6 rounded-tr-lg border-r-2 border-t-2 border-white/70" />
                                <span className="absolute bottom-0 left-0 h-6 w-6 rounded-bl-lg border-b-2 border-l-2 border-white/70" />
                                <span className="absolute bottom-0 right-0 h-6 w-6 rounded-br-lg border-b-2 border-r-2 border-white/70" />
                            </div>
                        </div>
                        {flash && <div className="pointer-events-none absolute inset-0 bg-white/80" />}
                        {hint && (
                            <p className="absolute inset-x-0 bottom-3 text-center text-xs text-white/80">{hint}</p>
                        )}
                    </>
                )}
            </div>

            {/* 底部：缩略图 + 快门 */}
            <div className="space-y-3 px-4 pb-6 pt-3">
                {shots.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto">
                        {shots.map((shot, index) => (
                            <div key={shot.url} className="relative shrink-0">
                                {/* 本地 objectURL 缩略图，next/image 不支持 */}
                                <img src={shot.url} alt={`第 ${index + 1} 张`} className="h-16 w-12 rounded object-cover" />
                                <button
                                    type="button"
                                    onClick={() => removeShot(index)}
                                    className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-white"
                                    aria-label={`删除第 ${index + 1} 张`}
                                >
                                    <Trash2 className="h-3 w-3" />
                                </button>
                            </div>
                        ))}
                    </div>
                )}

                {!error && (
                    <div className="flex items-center justify-between">
                        <button
                            type="button"
                            onClick={() => void toggleTorch()}
                            disabled={!torchSupported}
                            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 disabled:opacity-30"
                            aria-label="闪光灯"
                        >
                            {torchOn ? <Zap className="h-5 w-5 text-amber-300" /> : <ZapOff className="h-5 w-5" />}
                        </button>

                        <button
                            type="button"
                            onClick={capture}
                            disabled={!ready}
                            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white/80 disabled:opacity-40"
                            aria-label="拍照"
                        >
                            <span className="h-12 w-12 rounded-full bg-white" />
                        </button>

                        {shots.length > 0 ? (
                            <Button size="sm" className="h-10" onClick={() => finish(shots.map((shot) => shot.file))}>
                                完成（{shots.length}）
                            </Button>
                        ) : (
                            <span className="h-10 w-10" />
                        )}
                    </div>
                )}

                {!error && (
                    <button
                        type="button"
                        onClick={() => albumRef.current?.click()}
                        className="mx-auto block text-xs text-white/70 underline"
                    >
                        从相册选（可多选）
                    </button>
                )}

                {error && shots.length > 0 && (
                    <div className="flex justify-center">
                        <Button size="sm" className="h-10 px-6" onClick={() => finish(shots.map((shot) => shot.file))}>
                            完成（{shots.length} 张）→ 上传批改
                        </Button>
                    </div>
                )}
            </div>

            {/* 降级输入：系统相机 / 相册（非安全上下文也能用） */}
            <input
                ref={fallbackRef}
                type="file"
                accept="image/*"
                capture="environment"
                multiple
                className="sr-only"
                onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    appendShots(files);
                }}
            />
            <input
                ref={albumRef}
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                onChange={(event) => {
                    const files = Array.from(event.target.files ?? []);
                    event.target.value = "";
                    appendShots(files);
                }}
            />
        </div>
    );
}