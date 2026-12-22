import SwiftUI

struct OnboardingView: View {
    /// Whether this device offers "Sign in with your phone": every device but an iPhone.
    static func offersPhone(isPhone: Bool = ThisDevice.isPhone) -> Bool { !isPhone }

    @EnvironmentObject private var model: AppModel
    @State private var loading = false
    /// The one tick for the terms (`Onboarding`): Continue waits on it.
    @State private var tick = ConsentTick()
    /// KIFF's sign-in is open in the system's sheet, or its session is being made.
    @State private var signingInApp = false
    /// Continue's sign-in while it runs, so unticking the box ends it.
    @State private var inApp: Task<Void, Never>?
    /// Why the last sign-in didn't work; nil when the sheet was closed, or nothing went wrong.
    @State private var problem: String?
    /// KIFF said the terms changed since the tick: the box is unticked, and this says why.
    @State private var termsChanged = false
    /// iPad and Mac: "Sign in with your phone", the pairing QR, beside KIFF's sheet.
    @State private var pairing = false
    /// The terms version in force, read as the tick is shown: the one sent with the sign-in is the one the person saw.
    @State private var termsVersion: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            // Board 1, first run (docs/ios-app.md › Illustrations): a card opening. It shrinks on a short
            // phone rather than push the buttons off the screen.
            Illustration.firstRun.frame(maxWidth: .infinity)

            VStack(alignment: .leading, spacing: 12) {
                Text(Words.SignIn.Welcome.title)
                    .scaledFont(48, weight: .bold, design: .rounded, relativeTo: .title)
                    .foregroundColor(Theme.ink)
                Text(Words.SignIn.Welcome.lead)
                    .scaledFont(16)
                    .foregroundColor(Theme.soft)
                    .fixedSize(horizontal: false, vertical: true)
            }

            VStack(alignment: .leading, spacing: 10) {
                point(Words.SignIn.Welcome.insideLead, Words.SignIn.Welcome.insideRest, Theme.ok)
                point(Words.SignIn.Welcome.outsideLead, Words.SignIn.Welcome.outsideRest, Theme.amber)
                point(Words.SignIn.Welcome.revokedLead, Words.SignIn.Welcome.revokedRest, Theme.no)
            }

            Spacer()

            consent

            VStack(spacing: 10) {
                if let problem {
                    Text(problem).scaledFont(14).foregroundColor(Theme.no)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Button { signInInApp() } label: {
                    if signingInApp { ProgressView().tint(Theme.ink) } else { Text(Words.Common.continue) }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(!tick.canContinue || signingInApp)
                .accessibilityIdentifier("onboarding.continue")
                if Self.offersPhone() {
                    // The pairing claim carries the version the tick agreed to, so KIFF records it for this device.
                    Button(Words.SignIn.withPhone) { pairWithPhone() }
                        .buttonStyle(OutlineButtonStyle())
                        .disabled(!tick.canContinue || signingInApp)
                        .accessibilityIdentifier("onboarding.withPhone")
                }

                Button {
                    loading = true
                    Task {
                        await model.startSample()
                        loading = false
                    }
                } label: {
                    if loading { ProgressView().tint(Theme.ink) } else { Text(Words.Sample.tryIt) }
                }
                .buttonStyle(OutlineButtonStyle())
                .disabled(loading)
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 48)
        .padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .screenBackground()
        .task { termsVersion = try? await model.appTermsVersion() }
        // Unticked, every way in ends: the pairing sheet closes (its version goes with it) and Continue's sign-in is
        // cancelled, so a session KIFF gives after is ended at KIFF (`takeSession`), never kept.
        .onChange(of: tick.canContinue) { ticked in
            guard !ticked else { return }
            // The version goes now, not when the sheet's dismissal finishes: no claim is made after this.
            model.pairingClosed()
            pairing = false
            inApp?.cancel()
        }
        // However the pairing sheet closes, the ticked version goes with it: the next claim reads a fresh one.
        .sheet(isPresented: $pairing, onDismiss: { model.pairingClosed() }) {
            NavigationStack {
                PairSignInView(done: {
                    pairing = false
                }, termsChanged: {
                    // As the sheet does: unticked, why, and the new version for the new tick.
                    pairing = false
                    tick = ConsentTick()
                    termsChanged = true
                    Task { termsVersion = try? await model.appTermsVersion() }
                })
                .environmentObject(model)
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { pairing = false } } }
            }
        }
    }

    /// The version the person agrees to now, for both ways in: the Terms read if they couldn't be when the welcome
    /// showed, then the tick read after that wait, so a box unticked meanwhile opens neither. One function, so no way in
    /// can take its version another way.
    private func agreedVersion() async -> String? {
        if termsVersion == nil { termsVersion = try? await model.appTermsVersion() }
        guard tick.canContinue else { return nil }
        return termsVersion
    }

    /// "Sign in with your phone": the pairing claim carries the version the tick agreed to, read now if it couldn't be
    /// when the welcome showed, so the consent is recorded however the person signs in; without it, nothing opens.
    private func pairWithPhone() {
        problem = nil
        Task {
            let agreed = await agreedVersion()
            guard tick.canContinue else { return }
            guard let agreed else { problem = Words.SignIn.didntWork; return }
            model.pairingTermsVersion = agreed
            pairing = true
        }
    }

    /// Continue: KIFF's sign-in in the system's sheet (`AppSignIn`), then the celebration and the three cards.
    /// Closing the sheet leaves the welcome as it was; terms that changed since the tick untick the box.
    private func signInInApp() {
        problem = nil
        termsChanged = false
        signingInApp = true
        inApp = Task {
            defer { signingInApp = false }
            let agreed = await agreedVersion()
            guard tick.canContinue else { return }
            guard let agreed else { problem = Words.SignIn.didntWork; return }
            do {
                try await model.signInInApp(termsVersion: agreed, sheet: VendorSignIn.kiffSheet())
            } catch AppSignIn.Failure.closed {
            } catch KIFFClient.KIFFError.termsOutdated {
                tick = ConsentTick()
                termsChanged = true
                // The new version, for the new tick.
                termsVersion = try? await model.appTermsVersion()
            } catch where Task.isCancelled {
                // Unticked meanwhile: the welcome as it was, nothing said.
            } catch {
                problem = error.localizedDescription
            }
        }
    }

    /// One tick for the terms, with both Terms linked in it; privacy as links below it, never ticked; and the age line.
    /// The box is its own control, so tapping a link opens its page and never ticks the box.
    private var consent: some View {
        VStack(alignment: .leading, spacing: 10) {
            if termsChanged {
                Text(Words.Onboarding.termsChanged).scaledFont(14, weight: .semibold).foregroundColor(Theme.amberText)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Button { tick.toggle() } label: {
                    Image(systemName: tick.agreed ? "checkmark.square.fill" : "square")
                        .scaledFont(20)
                        .foregroundColor(tick.agreed ? Theme.amber : Theme.dim)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Words.Onboarding.consentTick(kiffTerms: Words.Onboarding.kiffTerms,
                                                                 tafsTerms: Words.Onboarding.tafsTerms))
                .accessibilityAddTraits(tick.agreed ? .isSelected : [])
                .accessibilityIdentifier("onboarding.tick")
                Text(Legal.linked(Words.Onboarding.consentTick(kiffTerms: "\u{1}", tafsTerms: "\u{2}"),
                                  [(Words.Onboarding.kiffTerms, Legal.kiffTerms), (Words.Onboarding.tafsTerms, Legal.terms)]))
                    .scaledFont(14).foregroundColor(Theme.ink).tint(Theme.amber)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(Legal.linked(Words.Onboarding.privacyLinks(kiffPrivacy: "\u{1}", tafsPrivacy: "\u{2}"),
                              [(Words.Onboarding.kiffPrivacy, Legal.kiffPrivacy), (Words.Onboarding.tafsPrivacy, Legal.privacy)]))
                .scaledFont(13).foregroundColor(Theme.soft).tint(Theme.amber)
                .fixedSize(horizontal: false, vertical: true)
            Text(Onboarding.ageLine())
                .scaledFont(12).foregroundColor(Theme.dim)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("onboarding.age")
        }
    }

    private func point(_ lead: String, _ rest: String, _ color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Circle().fill(color).frame(width: 9, height: 9).accessibilityHidden(true)
            (Text(lead).bold().foregroundColor(Theme.ink) + Text(" " + rest).foregroundColor(Theme.soft))
                .scaledFont(15)
        }
    }
}
