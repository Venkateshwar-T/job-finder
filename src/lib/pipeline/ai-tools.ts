const AI_TOOL_ALIASES: Record<string, string> = {
  runway: "Runway",
  runwayml: "Runway",
  "runway ml": "Runway",
  "runway gen 1": "Runway",
  "runway gen 2": "Runway",
  "runway gen 3": "Runway",
  "runway gen 4": "Runway",
  "runway gen1": "Runway",
  "runway gen2": "Runway",
  "runway gen3": "Runway",
  "runway gen4": "Runway",
  comfyui: "ComfyUI",
  "comfy ui": "ComfyUI",
  midjourney: "Midjourney",
  "mid journey": "Midjourney",
  heygen: "HeyGen",
  "hey gen": "HeyGen",
  elevenlabs: "ElevenLabs",
  "eleven labs": "ElevenLabs",
  "11labs": "ElevenLabs",
  kling: "Kling",
  "kling ai": "Kling",
  klingai: "Kling",
  sora: "Sora",
  "openai sora": "Sora",
  pika: "Pika",
  "pika labs": "Pika",
  "pika art": "Pika",
  synthesia: "Synthesia",
  luma: "Luma Dream Machine",
  "luma ai": "Luma Dream Machine",
  "luma dream machine": "Luma Dream Machine",
  "dream machine": "Luma Dream Machine",
  "stable diffusion": "Stable Diffusion",
  stablediffusion: "Stable Diffusion",
  sdxl: "Stable Diffusion",
  "sd 1 5": "Stable Diffusion",
  automatic1111: "Stable Diffusion",
  a1111: "Stable Diffusion",
  flux: "Flux",
  "flux 1": "Flux",
  "flux pro": "Flux",
  "flux dev": "Flux",
  "flux schnell": "Flux",
  descript: "Descript",
  firefly: "Adobe Firefly",
  "adobe firefly": "Adobe Firefly",
  capcut: "CapCut",
  "cap cut": "CapCut",
  veo: "Veo",
  "veo 2": "Veo",
  "veo 3": "Veo",
  veo2: "Veo",
  veo3: "Veo",
  "google veo": "Veo",
  krea: "Krea",
  "krea ai": "Krea",
  "opus clip": "Opus Clip",
  opusclip: "Opus Clip",
  "opus pro": "Opus Clip",
  topaz: "Topaz Video AI",
  "topaz video ai": "Topaz Video AI",
  hailuo: "Hailuo",
  "hailuo ai": "Hailuo",
  "minimax hailuo": "Hailuo",
  higgsfield: "Higgsfield",
  "higgsfield ai": "Higgsfield",
  seedance: "Seedance",
  wan: "Wan",
  "wan 2 1": "Wan",
  "dall e": "DALL-E",
  "dall e 3": "DALL-E",
  dalle: "DALL-E",
  ideogram: "Ideogram",
  magnific: "Magnific",
  "magnific ai": "Magnific",
  pikaso: "Pikaso",
  "freepik pikaso": "Pikaso",
  chatgpt: "ChatGPT",
  "gpt 4": "ChatGPT",
  "gpt 4o": "ChatGPT",
  claude: "Claude",
  gemini: "Gemini",
  "google gemini": "Gemini",
  suno: "Suno",
  "suno ai": "Suno",
  udio: "Udio",
  lora: "LoRA",
  loras: "LoRA",
};

function toTitleCase(value: string): string {
  return value
    .split(" ")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

/**
 * Normalizes an AI creative tool name or alias into its canonical display label.
 */
export function normalizeAiToolName(rawName: string): string | null {
  const collapsed = rawName.trim().replace(/\s+/g, " ");
  if (!collapsed) {
    return null;
  }

  const lookupKey = collapsed
    .toLowerCase()
    .replace(/[-._/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const canonical = AI_TOOL_ALIASES[lookupKey];
  if (canonical) {
    return canonical;
  }

  const isAllLower = collapsed === collapsed.toLowerCase();
  const isAllUpper = collapsed === collapsed.toUpperCase();
  if (isAllLower || isAllUpper) {
    return toTitleCase(collapsed);
  }

  return collapsed;
}
