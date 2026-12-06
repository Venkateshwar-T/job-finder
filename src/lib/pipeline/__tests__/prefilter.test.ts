import { describe, expect, it } from "vitest";
import { htmlToCleanText, prefilterListing } from "../prefilter";

describe("htmlToCleanText", () => {
  it("strips tags, scripts, styles, and collapses whitespace into readable text", () => {
    const html = `
      <div>
        <style>.hidden { display: none; }</style>
        <script>console.log("ignore me");</script>
        <h2>Video Editor</h2>
        <p>We use <strong>Runway Gen-3</strong> &amp; <em>Kling</em> daily.</p>
        <ul>
          <li>Premiere Pro</li>
          <li>After Effects</li>
        </ul>
      </div>
    `;

    const text = htmlToCleanText(html);

    expect(text).not.toContain("<");
    expect(text).not.toContain("console.log");
    expect(text).not.toContain(".hidden");
    expect(text).toContain("Video Editor");
    expect(text).toContain("We use Runway Gen-3 & Kling daily.");
    expect(text).toContain("Premiere Pro");
    expect(text).toContain("After Effects");
  });

  it("decodes entity-escaped HTML markup such as Greenhouse job descriptions", () => {
    const encodedHtml =
      "&lt;p&gt;Edit reels using &lt;strong&gt;CapCut&lt;/strong&gt; and ElevenLabs.&lt;/p&gt;";

    const text = htmlToCleanText(encodedHtml);

    expect(text).toBe("Edit reels using CapCut and ElevenLabs.");
  });
});

describe("prefilterListing", () => {
  it("keeps Video Editor whose description mentions Runway Gen-3 and Kling workflows", () => {
    const result = prefilterListing({
      title: "Video Editor",
      descriptionText:
        "We are looking for a creative editor experienced with Runway Gen-3 and Kling workflows for short-form campaigns.",
    });

    expect(result.keep).toBe(true);
    expect(result.matchedSignals.length).toBeGreaterThan(0);
  });

  it("keeps Social Media Manager, Photographer, and Content Creator without AI keywords", () => {
    const social = prefilterListing({
      title: "Social Media Manager",
      descriptionText:
        "Manage our Instagram, TikTok, and LinkedIn content calendar and community engagement.",
    });
    const photo = prefilterListing({
      title: "Photographer",
      descriptionText:
        "Shoot studio product photography, lighting setups, and Lightroom color grading.",
    });
    const creator = prefilterListing({
      title: "Content Creator",
      descriptionText:
        "Script, film, and publish engaging weekly brand storytelling videos.",
    });

    expect(social.keep).toBe(true);
    expect(photo.keep).toBe(true);
    expect(creator.keep).toBe(true);
  });

  it("rejects Senior Kubernetes Platform Engineer and Enterprise Account Executive", () => {
    const k8s = prefilterListing({
      title: "Senior Kubernetes Platform Engineer",
      descriptionText:
        "Design multi-region EKS clusters, Terraform modules, Helm charts, and CI/CD pipelines for backend services.",
    });
    const sales = prefilterListing({
      title: "Enterprise Account Executive",
      descriptionText:
        "Own full-cycle B2B SaaS sales pipeline, outbound prospecting, quota attainment, and contract negotiation.",
    });

    expect(k8s.keep).toBe(false);
    expect(sales.keep).toBe(false);
  });

  it("keeps Creative Technologist mentioning ComfyUI and ElevenLabs even without video editor in title", () => {
    const result = prefilterListing({
      title: "Creative Technologist",
      descriptionText:
        "Prototype generative visual pipelines with ComfyUI, custom LoRA nodes, and ElevenLabs voice synthesis for brand campaigns.",
    });

    expect(result.keep).toBe(true);
    expect(result.matchedSignals).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/creative technologist/i),
        expect.stringMatching(/comfyui/i),
        expect.stringMatching(/elevenlabs/i),
      ]),
    );
  });

  it("rejects pure engineering or medical roles even when AI tools appear only incidentally", () => {
    const backend = prefilterListing({
      title: "Staff Backend Engineer",
      descriptionText:
        "Build distributed Go microservices, Kubernetes operators, and GPU inference APIs supporting ComfyUI nodes.",
    });
    const nurse = prefilterListing({
      title: "Registered Nurse (ICU)",
      descriptionText:
        "Provide critical care patient monitoring and clinical documentation in our hospital unit.",
    });

    expect(backend.keep).toBe(false);
    expect(nurse.keep).toBe(false);
  });
});
