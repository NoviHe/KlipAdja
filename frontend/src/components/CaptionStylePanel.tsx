import { useState } from "react";
import { Sparkles, Type } from "lucide-react";
import type { CaptionConfig, CaptionPreset } from "../types/api";
import { SelectorBar } from "./ui";
import { SubtitleInspectorTab } from "./inspector/SubtitleInspectorTab";
import { HookInspectorTab } from "./inspector/HookInspectorTab";

interface Props {
  captionConfig: CaptionConfig;
  totalClipCount: number;
  presets: CaptionPreset[];
  forcedTab?: "subtitles" | "hook";
  onChange: (next: CaptionConfig) => void;
  onApplyToAll: () => Promise<void>;
  onSavePreset: (name: string) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
}

export function CaptionStylePanel({
  captionConfig,
  totalClipCount,
  presets,
  forcedTab,
  onChange,
  onApplyToAll,
  onSavePreset,
  onDeletePreset,
}: Props) {
  const [tab, setTab] = useState<"subtitles" | "hook">("subtitles");
  const activeTab = forcedTab ?? tab;

  return (
    <div className="space-y-3">
      {!forcedTab && (
        <SelectorBar
          size="sm"
          value={activeTab}
          onChange={(id) => setTab(id as "subtitles" | "hook")}
          items={[
            {
              id: "subtitles",
              label: "Subtitle Styles",
              icon: <Type className="h-3.5 w-3.5" />,
            },
            {
              id: "hook",
              label: "Hook Style",
              icon: <Sparkles className="h-3.5 w-3.5" />,
              badge: captionConfig.hook?.enabled ? "ON" : undefined,
            },
          ]}
        />
      )}

      {activeTab === "subtitles" ? (
        <SubtitleInspectorTab
          captionConfig={captionConfig}
          totalClipCount={totalClipCount}
          presets={presets}
          onChange={onChange}
          onApplyToAll={onApplyToAll}
          onSavePreset={onSavePreset}
          onDeletePreset={onDeletePreset}
        />
      ) : (
        <HookInspectorTab
          captionConfig={captionConfig}
          totalClipCount={totalClipCount}
          presets={presets}
          onChange={onChange}
          onApplyToAll={onApplyToAll}
          onSavePreset={onSavePreset}
          onDeletePreset={onDeletePreset}
        />
      )}
    </div>
  );
}
