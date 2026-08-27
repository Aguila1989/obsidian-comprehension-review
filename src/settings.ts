import { App, PluginSettingTab, Setting } from "obsidian";
import { DEFAULT_LLM_SETTINGS, LlmSettings } from "./llm";
import type ComprehensionReviewPlugin from "./main";

export interface ComprehensionReviewSettings extends LlmSettings {
  questionsPerNote: number;
  passThreshold: number;
}

export const DEFAULT_SETTINGS: ComprehensionReviewSettings = {
  ...DEFAULT_LLM_SETTINGS,
  questionsPerNote: 4,
  passThreshold: 70,
};

export class ComprehensionReviewSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: ComprehensionReviewPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl).setName("LLM connection").setHeading();

    new Setting(containerEl)
      .setName("API base URL")
      .setDesc("OpenAI-compatible endpoint. Works with OpenAI, Ollama, LM Studio, etc.")
      .addText((text) =>
        text
          .setPlaceholder("https://api.openai.com/v1")
          .setValue(this.plugin.settings.baseUrl)
          .onChange(async (value) => {
            this.plugin.settings.baseUrl = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("API key")
      .setDesc("Left blank for local servers that don't require one (e.g. Ollama).")
      .addText((text) => {
        text.inputEl.type = "password";
        text
          .setPlaceholder("sk-...")
          .setValue(this.plugin.settings.apiKey)
          .onChange(async (value) => {
            this.plugin.settings.apiKey = value.trim();
            await this.plugin.saveSettings();
          });
      });

    new Setting(containerEl)
      .setName("Chat model")
      .setDesc("Model used to generate questions and grade answers.")
      .addText((text) =>
        text
          .setPlaceholder("gpt-4o-mini")
          .setValue(this.plugin.settings.chatModel)
          .onChange(async (value) => {
            this.plugin.settings.chatModel = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl).setName("Review behavior").setHeading();

    new Setting(containerEl)
      .setName("Questions per note")
      .setDesc("How many open comprehension questions to generate per review session (3-5 recommended).")
      .addSlider((slider) =>
        slider
          .setLimits(3, 5, 1)
          .setValue(this.plugin.settings.questionsPerNote)
          .onChange(async (value) => {
            this.plugin.settings.questionsPerNote = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName("Pass threshold")
      .setDesc("Minimum average score (0-100) considered a passing review session.")
      .addSlider((slider) =>
        slider
          .setLimits(40, 95, 5)
          .setValue(this.plugin.settings.passThreshold)
          .onChange(async (value) => {
            this.plugin.settings.passThreshold = value;
            await this.plugin.saveSettings();
          })
      );
  }
}
