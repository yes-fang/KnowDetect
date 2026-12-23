import type { VendorConfig, VendorProviderId } from '../ai/vendor-presets';
import type { MiniMaxCodeConfig } from '../minimax-code/constants';
import type { TtsConfig } from '../tts/constants';

// OpenAI 实例配置
export interface OpenAIInstance {
    id: string;           // 唯一标识 (UUID)
    name: string;         // 用户自定义名称
    /**
     * 推理强度（透传给接口的 reasoning_effort）。
     * 不填＝不改调用方默认；批改这类「看图抄答案」任务填 none 可把单页从 100~200s 降到 10~20s
     * （实测 auto/ 落到 codearts 时思考烧掉 1.9 万推理 token，占掉 200s 里的绝大部分）。
     * 取值：none / minimal / low / medium / high / xhigh / max
     */
    reasoningEffort?: string;
    apiKey: string;
    baseUrl: string;
    model: string;
}

// MiniMax、GLM 等国产大模型官方渠道（OpenAI 兼容接口），每个渠道一组配置
export type VendorConfigs = { [K in VendorProviderId]?: VendorConfig };

/** 管理员同意使用协议的记录（实例级，不记录是哪位管理员） */
export interface EulaConfig {
    /** 最近一次同意的协议版本，如 v1；从未同意时不存在 */
    acceptedVersion?: string;
    acceptedAt?: string;
    /** initialize 初始化链接 | preset 安装向导预置 | admin-dialog 设置或升级对话框 */
    acceptedBy?: 'initialize' | 'preset' | 'admin-dialog';
}

/** 匿名遥测的实例级开关，见 doc/TELEMETRY_DESIGN.md */
export interface TelemetryConfig {
    /** 本地记录，默认关闭 */
    recording?: boolean;
    /** 错误回报，只在本地记录或外发开启时生效 */
    errors?: boolean;
    /** 外发到收集服务；同意协议时写入 true，缺省 false */
    forwarding?: boolean;
    /** 收集服务地址，留空使用官方地址 */
    endpoint?: string;
    /** 本地记录的保留天数，1–365 */
    retentionDays?: number;
    /** 存量实例的告知横幅被关闭的时间 */
    noticeDismissedAt?: string | null;
    /** 上次外发成功的时间，系统维护 */
    lastFlushAt?: string | null;
}

export interface AppConfig extends VendorConfigs {
    aiProvider: 'gemini' | 'openai' | 'azure' | 'anthropic' | 'minimax-code' | 'workbuddy-cli' | VendorProviderId;
    allowRegistration?: boolean;
    /** 普通用户每天可发起的 AI 调用次数，0 表示不限制；管理员不受限制 */
    aiDailyLimit?: number;
    /** 同一模型同时进行的 AI 调用上限，超出的调用排队；默认 5 */
    aiConcurrencyLimit?: number;
    timeZone?: string;
    /** 管理员完成（或跳过）安装向导的时间，ISO 字符串；未设置时新安装会自动进入向导 */
    setupCompletedAt?: string;
    openai?: {
        instances?: OpenAIInstance[];
        activeInstanceId?: string;
        /**
         * 备用型号：主模型超时/报错/返回 0 题时，用同一个实例（同 baseUrl、同 key）换这个型号重跑一次。
         * 留空＝不兜底。沿用主实例的 reasoningEffort 等参数，只换 model。
         */
        fallbackModel?: string;
    };
    gemini?: {
        apiKey?: string;
        baseUrl?: string;
        model?: string;
    };
    azure?: {
        apiKey?: string;
        endpoint?: string;       // Azure 资源端点 (https://xxx.openai.azure.com)
        deploymentName?: string; // 部署名称
        apiVersion?: string;     // API 版本
        model?: string;          // 显示用模型名
    };
    // Anthropic 及兼容接口（baseUrl 不含 /v1，如 https://api.anthropic.com）
    anthropic?: {
        apiKey?: string;
        baseUrl?: string;
        model?: string;
    };
    // MiniMax Code OAuth 渠道：模型与自动签到开关；登录凭据另存于 minimax-code.json
    minimaxCode?: MiniMaxCodeConfig;
    // WorkBuddy 本机 CLI（复用已登录 WorkBuddy 内置模型/积分；无需 API Key）
    workbuddyCli?: {
        model?: string;
        cliPath?: string;
    };
    prompts?: {
        analyze?: string;
        similar?: string;
    };
    timeouts?: {
        analyze?: number; // 毫秒
    };
    /** 动画语音讲解的朗读方式：浏览器本地语音或云端语音合成 */
    tts?: TtsConfig;
    /** 使用协议同意状态，只能经同意接口写入 */
    eula?: EulaConfig;
    /** 匿名遥测设置，只能经管理员遥测接口写入 */
    telemetry?: TelemetryConfig;
}

// 旧版 OpenAI 配置格式（用于迁移检测）
export interface LegacyOpenAIConfig {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
}
