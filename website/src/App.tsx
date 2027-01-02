import { StarfieldCanvas } from "./components/StarfieldCanvas";
import { UpdateDemo } from "./UpdateDemo";
import { Navbar } from "./components/Navbar";
import { HeroShowcase } from "./components/HeroShowcase";
import { OrbitalModelWheel } from "./components/OrbitalModelWheel";
import {
  BrowserSection,
  CommunitySection,
  EverydaySection,
  EngineSection,
  FaqSection,
  FooterCta,
  Reveal,
  SectionHead,
  WorkSection,
} from "./components/FeatureSections";

export default function App() {
  if (window.location.pathname.replace(/\/$/, "") === "/update-demo") {
    return <UpdateDemo />;
  }

  return (
    <div className="relative min-h-screen">
      {/* Cosmic backdrop: nebula glows + twinkling starfield canvas */}
      <div className="nebula nebula-violet" aria-hidden="true" />
      <div className="nebula nebula-aurora" aria-hidden="true" />
      <div className="nebula nebula-nova" aria-hidden="true" />
      <StarfieldCanvas />

      <Navbar />

      <main className="relative z-10">
        <HeroShowcase />
        <BrowserSection />

        {/* #privacy — AI orbit model selector */}
        <section id="privacy" className="section">
          <div className="container-page">
            <SectionHead
              id="privacy-title"
              title={<>AI is optional. Disable anytime. Customize everything.</>}
              lede="Pick any model, or none at all — local LM Studio and Ollama, cloud providers with OS-Keychain keys, or fully off. Parikaram is a full browser either way."
            />
            <Reveal className="mt-14">
              <OrbitalModelWheel />
            </Reveal>
            <Reveal className="mt-10" delay={0.06}>
              <div className="grid grid-cols-1 gap-3 text-center sm:grid-cols-3">
                {[
                  ["No telemetry", "Nothing about how you browse is collected — ever."],
                  ["No account to browse", "Until you choose otherwise, Parikaram never phones home."],
                  ["Open source", "Every line is on GitHub, where you can audit it yourself."],
                ].map(([title, detail]) => (
                  <div key={title} className="card p-5">
                    <div className="text-[14px] font-semibold">{title}</div>
                    <div className="mt-1.5 text-[12px] leading-relaxed text-[var(--color-faint)]">{detail}</div>
                  </div>
                ))}
              </div>
            </Reveal>
          </div>
        </section>

        <WorkSection />
        <EverydaySection />
        <EngineSection />
        <FaqSection />
        <CommunitySection />
      </main>

      <FooterCta />
    </div>
  );
}
