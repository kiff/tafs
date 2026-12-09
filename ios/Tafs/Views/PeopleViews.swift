import SwiftUI


/// People and groups, in Settings: the account's groups, each with its people
/// and the tafs it uses. A manager sees the group's work on those tafs; its members use
/// them. KIFF keeps all of it; the app shows what KIFF says, and each change is the
/// person's act behind Face ID.
struct PeopleGroupsView: View {
    static var title: String { Words.People.title }
    /// The screen reads again a minute after a change, then slower while nothing changes, up to five minutes.
    static let baseWait: UInt64 = 60_000_000_000
    static let capWait: UInt64 = 300_000_000_000
    @EnvironmentObject private var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var naming: GroupNaming?
    @State private var adding: KIFFClient.Group?
    @State private var deleting: KIFFClient.Group?
    @State private var loaded = false

    var body: some View {
        List {
            if let error = model.peopleError {
                Section { Text(error).scaledFont(14).foregroundColor(Theme.no) }
            }
            if let account = model.kiffAccount {
                Section {
                    Text(AccountLines.people(account, count: model.people.count))
                        .scaledFont(14).foregroundColor(Theme.soft)
                }
            }
            ForEach(model.groups) { group in
                Section {
                    ForEach(group.members.sorted(by: Self.managersFirst(model)), id: \.subject) { member in
                        memberRow(member, in: group)
                    }
                    // KIFF's default group has everyone on the account in it: no one is added to it.
                    if model.managesGroup(group) && group.everyone != true {
                        Button { adding = group } label: {
                            Label(Words.Drawn.People.addSomeoneTo(name: "\(group.shownName)"), systemImage: "plus").scaledFont(15)
                        }
                    }
                } header: {
                    groupHeader(group)
                }
            }
            if loaded && model.groups.isEmpty && model.peopleError == nil {
                Text(Words.People.noGroups).scaledFont(14).foregroundColor(Theme.dim)
            }
        }
        .scrollContentBackground(.hidden)
        .pageColumn(PageWidth.reading)
        .screenBackground()
        .navigationTitle(Self.title)
        .toolbar {
            if model.canManagePeople {
                ToolbarItem(placement: .primaryAction) {
                    // "+" alone didn't say it makes a group, and iPadOS draws a toolbar Label as its
                    // icon only (the 793 retest): the button is words.
                    Button { naming = GroupNaming(group: nil) } label: { Text(Words.People.addGroup) }
                        .accessibilityLabel(Words.People.newGroup)
                }
            }
        }
        .refreshable { await model.refreshPeople() }
        // Read again while it's open, so someone who joins shows without leaving the screen.
        // A minute apart while it changes, then slower while the answers are the same (up to five minutes), with jitter; none while the
        // app isn't in front (the phone isn't looking at it), and again at once when it comes back.
        .task(id: scenePhase) {
            guard scenePhase == .active else { return }
            var wait = Self.baseWait
            while !Task.isCancelled {
                let before = model.peopleSignature
                await model.refreshPeople(); loaded = true
                wait = PollPace.quietWait(after: wait, changed: model.peopleSignature != before, base: Self.baseWait, cap: Self.capWait)
                try? await Task.sleep(nanoseconds: PollPace.jittered(wait))
            }
        }
        .sheet(item: $naming) { n in GroupNameSheet(naming: n).environmentObject(model) }
        .sheet(item: $adding) { g in AddToGroupSheet(group: g).environmentObject(model) }
        .confirmationDialog(deleting.map { Words.Drawn.People.deleteGroupTitle(group: $0.shownName) } ?? Words.People.deleteThisGroupTitle, isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
                            titleVisibility: .visible, presenting: deleting) { group in
            Button(Words.Drawn.People.deleteGroupButton(group: "\(group.shownName)"), role: .destructive) {
                Task { await model.changePeople(Words.People.deleteGroup(group: "\(group.shownName)")) { try await $0.deleteGroup(group.id) } }
            }
        } message: { group in
            Text(Words.People.deleteGroupBody)
        }
    }

    /// A group's name, the tafs it uses, and its actions for whoever may take them.
    private func groupHeader(_ group: KIFFClient.Group) -> some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(group.shownName).scaledFont(15, weight: .semibold).foregroundColor(Theme.ink).textCase(nil)
                Text(Self.uses(group, model)).scaledFont(12).foregroundColor(Theme.dim).textCase(nil)
            }
            Spacer()
            if model.canManagePeople && group.everyone != true {
                Menu {
                    Button(Words.People.rename) { naming = GroupNaming(group: group) }
                    Button(Words.People.delete, role: .destructive) { deleting = group }
                } label: {
                    Image(systemName: "ellipsis.circle").foregroundColor(Theme.soft)
                }
                .accessibilityLabel(Words.Drawn.People.groupActions(group: group.shownName))
            }
        }
    }

    private func memberRow(_ member: KIFFClient.GroupMember, in group: KIFFClient.Group) -> some View {
        let person = model.person(member.subject)
        return HStack(spacing: 12) {
            PersonBadge(label: person?.label ?? member.subject)
            VStack(alignment: .leading, spacing: 2) {
                Text(person?.label ?? member.subject).scaledFont(15).foregroundColor(Theme.ink).oneLineUnlessLarge()
                Text(member.isManager ? Words.People.manager : Words.People.member).scaledFont(12).foregroundColor(member.isManager ? Theme.amber : Theme.dim)
            }
            Spacer()
        }
        .accessibilityElement(children: .combine)
        .swipeActions {
            if mayRemove(member, from: group) {
                Button(Words.Taf.Remove.button, role: .destructive) {
                    Task { await model.changePeople(Words.People.removeFromGroup(who: "\(person?.label ?? member.subject)", group: "\(group.shownName)")) { try await $0.removeGroupMember(group.id, subject: member.subject) } }
                }
            }
        }
        .contextMenu {
            // Naming or changing a manager is for whoever manages people (KIFF's
            // members.manage), not for the group's manager.
            if model.canManagePeople {
                let role = member.isManager ? "member" : "manager"
                Button(member.isManager ? Words.People.makeMember : Words.People.makeManager) {
                    Task { await model.changePeople(member.isManager ? Words.People.makeRoleMember(who: person?.label ?? member.subject, group: group.shownName) : Words.People.makeRoleManager(who: person?.label ?? member.subject, group: group.shownName)) { try await $0.setGroupMember(group.id, subject: member.subject, role: role) } }
                }
            }
            if mayRemove(member, from: group) {
                Button(Words.Drawn.People.removeFrom(group: "\(group.shownName)"), role: .destructive) {
                    Task { await model.changePeople(Words.People.removeFromGroup(who: "\(person?.label ?? member.subject)", group: "\(group.shownName)")) { try await $0.removeGroupMember(group.id, subject: member.subject) } }
                }
            }
        }
    }

    /// A group's manager removes its members; removing a manager is for whoever manages
    /// people, as KIFF allows.
    /// No one is removed from KIFF's default group: it's everyone on the account (as Android).
    static func mayRemove(_ member: KIFFClient.GroupMember, from group: KIFFClient.Group, canManagePeople: Bool, managesGroup: Bool) -> Bool {
        group.everyone != true && (canManagePeople || (managesGroup && !member.isManager))
    }

    private func mayRemove(_ member: KIFFClient.GroupMember, from group: KIFFClient.Group) -> Bool {
        Self.mayRemove(member, from: group, canManagePeople: model.canManagePeople, managesGroup: model.managesGroup(group))
    }

    /// "Uses Refunds and Invoices", or that it uses none yet.
    static func uses(_ group: KIFFClient.Group, _ model: AppModel) -> String {
        let names = group.agents.compactMap { model.tafName(agent: $0) }
        if names.isEmpty { return group.everyone == true ? Words.People.everyoneUsesNone : Words.People.usesNone }
        return Words.People.uses(tafs: Words.list(names.sorted()))
    }

    static func managersFirst(_ model: AppModel) -> (KIFFClient.GroupMember, KIFFClient.GroupMember) -> Bool {
        { a, b in
            if a.isManager != b.isManager { return a.isManager }
            return (model.person(a.subject)?.label ?? a.subject).lowercased() < (model.person(b.subject)?.label ?? b.subject).lowercased()
        }
    }
}

/// A new group's name, or a group's new one.
struct GroupNaming: Identifiable {
    var group: KIFFClient.Group?
    var id: String { group?.id ?? "new" }
}

struct GroupNameSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let naming: GroupNaming
    @State private var name = ""
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                DriveField(Words.People.groupNameHint, text: $name)
                    .textInputAutocapitalization(.words)
                    .submitLabel(.done)
                    .onSubmit { save() }
                Text(naming.group == nil
                     ? Words.People.newGroupHint
                     : Words.People.renameHint)
                    .scaledFont(13).foregroundColor(Theme.dim)
            }
            .scrollContentBackground(.hidden)
            .screenBackground()
            .navigationTitle(naming.group == nil ? Words.People.newGroup : Words.Drawn.People.renameGroupTitle(group: naming.group?.shownName ?? ""))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(naming.group == nil ? Words.People.create : Words.Common.save) { save() }
                        .disabled(trimmed.isEmpty || saving)
                }
            }
            .onAppear { name = naming.group?.name ?? "" }
        }
    }

    private var trimmed: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }

    private func save() {
        guard !trimmed.isEmpty, !saving else { return }
        saving = true
        let name = trimmed
        Task {
            let done: Bool
            if let group = naming.group {
                done = await model.changePeople(Words.People.renameGroup(group: "\(group.shownName)", name: "\(name)")) { try await $0.renameGroup(group.id, to: name) }
            } else {
                done = await model.changePeople(Words.People.createGroup(name: "\(name)")) { try await $0.createGroup(name: name) }
            }
            saving = false
            if done { dismiss() }
        }
    }
}

/// Adds one of the account's people to a group, as a member or its manager.
struct AddToGroupSheet: View {
    @EnvironmentObject private var model: AppModel
    @Environment(\.dismiss) private var dismiss
    let group: KIFFClient.Group
    @State private var asManager = false

    var body: some View {
        NavigationStack {
            List {
                // Naming a manager is for whoever manages people (KIFF's members.manage).
                if model.canManagePeople {
                    Section {
                        Toggle(Words.People.asManager, isOn: $asManager)
                    } footer: {
                        Text(Words.People.managerExplains)
                    }
                }
                Section {
                    ForEach(outside) { person in
                        Button {
                            Task {
                                let role = asManager && model.canManagePeople ? "manager" : "member"
                                if await model.changePeople(Words.People.addToGroup(who: "\(person.label)", group: "\(group.shownName)"), { try await $0.setGroupMember(group.id, subject: person.subject, role: role) }) {
                                    dismiss()
                                }
                            }
                        } label: {
                            HStack(spacing: 12) {
                                PersonBadge(label: person.label)
                                Text(person.label).scaledFont(15).foregroundColor(Theme.ink).oneLineUnlessLarge()
                            }
                        }
                    }
                    if outside.isEmpty {
                        Text(Words.People.everyoneIn)
                            .scaledFont(14).foregroundColor(Theme.dim)
                    }
                } header: { Text(Words.People.accountPeopleTitle) }
                if let error = model.peopleError {
                    Section { Text(error).scaledFont(14).foregroundColor(Theme.no) }
                }
            }
            .scrollContentBackground(.hidden)
            .screenBackground()
            .navigationTitle(Words.Drawn.People.addTo(group: "\(group.shownName)"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(Words.Common.cancel) { dismiss() } } }
        }
    }

    /// The account's people not in the group yet.
    private var outside: [KIFFClient.Person] {
        let inside = Set(group.members.map(\.subject))
        return model.people.filter { !inside.contains($0.subject) }
    }
}

/// A person's initial in a circle: KIFF names people by email, so it's the email's first
/// letter.
struct PersonBadge: View {
    let label: String
    var size: CGFloat = 32

    var body: some View {
        Text(String(label.prefix(1)).uppercased())
            .scaledFont(14, weight: .semibold)
            .foregroundColor(Theme.ink)
            .frame(width: size, height: size)
            .background(Circle().fill(Theme.raised))
            .accessibilityHidden(true)
    }
}
