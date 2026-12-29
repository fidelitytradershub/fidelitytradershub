"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { trackEvent } from "@/lib/analytics";

export default function RegisterPage() {
  const [fullName, setFullName] = useState("");
  const [nickname, setNickname] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [emailOptIn, setEmailOptIn] = useState(false);

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const cleanedName = fullName.trim();
    const cleanedNickname = nickname.trim();
    const cleanedPhone = phoneNumber.trim();
    const cleanedEmail = email.trim().toLowerCase();

    if (!cleanedName) {
      alert("Please enter your full name.");
      return;
    }

    if (!cleanedPhone) {
      alert("Please enter your phone number.");
      return;
    }

    if (!cleanedEmail) {
      alert("Please enter your email address.");
      return;
    }

    if (password.length < 8) {
      alert("Your password must contain at least 8 characters.");
      return;
    }

    if (password !== confirmPassword) {
      alert("Passwords do not match.");
      return;
    }

    setCreatingAccount(true);

    const nameParts = cleanedName.split(/\s+/);
    const firstName = nameParts[0] || "";
    const lastName =
      nameParts.length > 1
        ? nameParts.slice(1).join(" ")
        : "";

    // Preserve campaign attribution on the auth account so the verified
    // signup can be matched to the social platform that brought the user in.
    const campaignParams = new URLSearchParams(window.location.search);
    const referrerHost = (() => {
      try {
        return document.referrer ? new URL(document.referrer).hostname.toLowerCase().replace(/^www\\./, "") : "";
      } catch {
        return "";
      }
    })();
    const inferredReferrerSource =
      referrerHost === "x.com" || referrerHost === "twitter.com" ? "x" :
      referrerHost.includes("tiktok.com") ? "tiktok" :
      referrerHost.includes("instagram.com") ? "instagram" :
      referrerHost.includes("facebook.com") ? "facebook" :
      referrerHost.includes("youtube.com") || referrerHost === "youtu.be" ? "youtube" :
      referrerHost.includes("reddit.com") ? "reddit" :
      referrerHost.includes("whatsapp.com") ? "whatsapp" : "";
    const rawSource = (
      campaignParams.get("utm_source") ||
      campaignParams.get("source") ||
      inferredReferrerSource ||
      "website"
    ).trim().toLowerCase();
    const sourceAliases: Record<string, string> = {
      twitter: "x",
      "twitter.com": "x",
      "x.com": "x",
      tiktok: "tiktok",
      "tiktok.com": "tiktok",
      instagram: "instagram",
      "instagram.com": "instagram",
      facebook: "facebook",
      "facebook.com": "facebook",
      youtube: "youtube",
      "youtube.com": "youtube",
      reddit: "reddit",
      whatsapp: "whatsapp",
      referral: "referral",
    };
    const acquisitionSource = sourceAliases[rawSource] || "website";
    const safeReferrer = /^https?:\/\//i.test(document.referrer)
      ? document.referrer.slice(0, 800)
      : null;

    const { error } = await supabase.auth.signUp({
      email: cleanedEmail,
      password,
      options: {
        data: {
          full_name: cleanedName,
          first_name: firstName,
          last_name: lastName,
          nickname: cleanedNickname || null,
          phone_number: cleanedPhone,
          phone: cleanedPhone,
          fth_free_journal_offer: "FTH_FREE_JOURNAL_30D",
          fth_acquisition_source: acquisitionSource,
          fth_acquisition_campaign: (campaignParams.get("utm_campaign") || "fth-free-journal").slice(0, 120),
          fth_acquisition_medium: (campaignParams.get("utm_medium") || "").slice(0, 80),
          fth_acquisition_content: (campaignParams.get("utm_content") || "").slice(0, 120),
          fth_acquisition_url: safeReferrer,
          fth_landing_page: window.location.pathname,
          fth_whatsapp_opt_in: whatsappOptIn,
          fth_email_opt_in: emailOptIn,
          fth_consent_recorded_at: whatsappOptIn || emailOptIn ? new Date().toISOString() : null,
          fth_lead_id: campaignParams.get("lead") || campaignParams.get("utm_content") || null,
        },
        emailRedirectTo: `${window.location.origin}/logins`,
      },
    });

    if (error) {
      alert(error.message);
      setCreatingAccount(false);
      return;
    }

    trackEvent("sign_up", { method: "email", source: acquisitionSource, campaign: campaignParams.get("utm_campaign") || "fth-free-journal" });
    setCreatingAccount(false);

    alert(
      "Account created successfully! Please verify your email. Your 30-day Basic Trade Journal access will activate automatically after verification. Sign in after verifying to start journaling."
    );

    window.location.href = "/logins";
  }

  const inputClassName = "fth-register-input w-full rounded-xl px-4 py-3 outline-none transition";

  return (
    <main className="fth-register-page fth-auth-shell min-h-[100svh] px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto grid min-h-[calc(100svh-3rem)] w-full max-w-6xl overflow-hidden rounded-[30px] border shadow-2xl lg:grid-cols-[0.9fr_1.1fr]">
        <aside className="fth-register-aside fth-auth-aside hidden flex-col justify-between p-10 lg:flex">
          <Link href="/" aria-label="Fidelity Traders Hub home" className="relative block h-[48px] w-[180px]">
              <Image
                src="/fidelity-wordmark-dark.png"
                alt="Fidelity Traders Hub"
                fill
                priority
                sizes="180px"
                className="object-contain object-left"
              />
            </Link>
          <div>
            <span className="fth-register-kicker">JOIN A GROWING TRADING COMMUNITY</span>
            <h2 className="mt-5 max-w-md text-5xl font-black leading-[1.05] tracking-tight">Trade smarter.<br /><span className="text-[#c4ff00]">Go further.</span></h2>
            <p className="mt-5 max-w-md text-base leading-7 text-slate-300">Your trading tools, flexible payment options and progress tracking — organized in one place.</p>
            <div className="fth-auth-benefits mt-9 grid gap-3 text-sm font-semibold">
              <div><span className="fth-auth-benefit-icon">01</span><p><strong>Trusted products</strong><small>TradingView, prop firms and trading tools.</small></p></div>
              <div><span className="fth-auth-benefit-icon">02</span><p><strong>Flexible payments</strong><small>Convenient payment options for your purchases.</small></p></div>
              <div><span className="fth-auth-benefit-icon">03</span><p><strong>Track your progress</strong><small>Manage requests and organize your trading journal.</small></p></div>
              <div><span className="fth-auth-benefit-icon">04</span><p><strong>Support when you need it</strong><small>Get help from the Fidelity Traders Hub team.</small></p></div>
            </div>
          </div>
          <p className="text-xs opacity-60">Fidelity Nasir Innovation Limited</p>
        </aside>
        <section className="fth-register-panel flex items-center justify-center p-5 sm:p-9 lg:p-12">
          <div className="fth-register-form-card mx-auto w-full max-w-[470px] rounded-[26px] p-5 sm:p-8 lg:p-9">
        <div className="mb-5 text-center sm:mb-8">
          <div className="mb-3 flex justify-center sm:mb-5">
            <div className="relative h-[44px] w-[172px] sm:h-[58px] sm:w-[205px]">
              <Image
                src="/fidelity-wordmark-dark.png"
                alt="Fidelity Traders Hub"
                fill
                priority
                sizes="(max-width: 640px) 172px, 205px"
                className="object-contain"
              />
            </div>
          </div>

          <h1 className="fth-auth-heading text-2xl font-bold text-white sm:text-3xl">
            Create Your Account
          </h1>

          <p className="mt-1.5 text-sm text-slate-400 sm:mt-2 sm:text-base">
            Join Fidelity Traders Hub and start your journey.
          </p>
          <div className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-left">
            <p className="text-sm font-black text-emerald-200">Get 30 days of Basic Trade Journal FREE</p>
            <p className="mt-1 text-xs leading-5 text-emerald-100/80">Create your account and verify your email. Your Basic Journal access activates automatically—no payment or manual approval required.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
          <div>
            <label
              htmlFor="fullName"
              className="mb-1.5 block text-sm font-medium text-slate-300 sm:mb-2"
            >
              Full Name
            </label>

            <input
              id="fullName"
              type="text"
              required
              autoComplete="name"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              placeholder="Enter your full name"
              className={inputClassName}
            />
          </div>

          <div>
            <label
              htmlFor="nickname"
              className="mb-1.5 block text-sm font-medium text-slate-300 sm:mb-2"
            >
              Nickname{" "}
              <span className="font-normal text-slate-500">
                (optional)
              </span>
            </label>

            <input
              id="nickname"
              type="text"
              maxLength={30}
              autoComplete="nickname"
              value={nickname}
              onChange={(event) => setNickname(event.target.value)}
              placeholder="What should we call you?"
              className={inputClassName}
            />

            <p className="mt-1.5 text-xs text-slate-500 sm:mt-2">
              This name can be used to welcome you on your dashboard.
            </p>
          </div>

          <div>
            <label
              htmlFor="phoneNumber"
              className="mb-1.5 block text-sm font-medium text-slate-300 sm:mb-2"
            >
              Phone Number
            </label>

            <input
              id="phoneNumber"
              type="tel"
              required
              autoComplete="tel"
              value={phoneNumber}
              onChange={(event) => setPhoneNumber(event.target.value)}
              placeholder="+234 801 234 5678"
              className={inputClassName}
            />
          </div>

          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-sm font-medium text-slate-300 sm:mb-2"
            >
              Email Address
            </label>

            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              className={inputClassName}
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-sm font-medium text-slate-300 sm:mb-2"
            >
              Password
            </label>

            <input
              id="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Create a password"
              className={inputClassName}
            />

            <p className="mt-1.5 text-xs text-slate-500 sm:mt-2">
              Use at least 8 characters.
            </p>
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="mb-1.5 block text-sm font-medium text-slate-300 sm:mb-2"
            >
              Confirm Password
            </label>

            <input
              id="confirmPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              placeholder="Confirm your password"
              className={inputClassName}
            />
          </div>

          <label className="flex items-start gap-3 text-sm text-slate-300">
            <input type="checkbox" checked={whatsappOptIn} onChange={(e) => setWhatsappOptIn(e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-400" />
            <span>Yes, Fidelity Traders Hub may message me on WhatsApp about prop firm accounts, TradingView and community updates. (Optional)</span>
          </label>
          <label className="flex items-start gap-3 text-sm text-slate-300">
            <input type="checkbox" checked={emailOptIn} onChange={(e) => setEmailOptIn(e.target.checked)} className="mt-1 h-4 w-4 accent-emerald-400" />
            <span>Yes, email me Fidelity Traders Hub offers and updates. (Optional)</span>
          </label>
          <p className="text-center text-xs leading-5 text-emerald-300">
            Register and verify your email to receive 30 days of Basic Trade Journal access automatically. No payment or separate application is required.
          </p>

          <button
            type="submit"
            disabled={creatingAccount}
            className="w-full rounded-xl bg-[#b7ff00] py-3 font-semibold text-[#061006] transition hover:bg-[#a6e600] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {creatingAccount
              ? "Creating Account..."
              : "Create Account"}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-400 sm:mt-7">
          Already have an account?{" "}
          <Link
            href="/logins"
            className="font-semibold text-[#b7ff00] hover:text-[#d2ff66]"
          >
            Sign In
          </Link>
        </p>
        
          </div>
        </section>
      </div>
    </main>
  );
}
