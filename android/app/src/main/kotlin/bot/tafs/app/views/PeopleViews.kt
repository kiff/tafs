package bot.tafs.app.views

import bot.tafs.app.design.tapping
import bot.tafs.app.model.shownName
import bot.tafs.app.model.Words
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.DriveMenu
import bot.tafs.app.drive.DriveAlert
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import bot.tafs.app.design.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import bot.tafs.app.app.AppState
import bot.tafs.app.design.Panel
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.kiff.Group
import bot.tafs.app.kiff.GroupMember
import bot.tafs.app.kiff.Share
import bot.tafs.app.model.PeopleWords
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What People and groups and Share ask of the model: each change is one confirmation, then everything is read again. */
class PeopleActions(
  val refresh: suspend () -> Unit,
  val createGroup: suspend (String) -> Boolean,
  val renameGroup: suspend (Group, String) -> Boolean,
  val deleteGroup: suspend (Group) -> Boolean,
  /** Adds someone to a group, or changes their role in it: manager or member. */
  val setMember: suspend (Group, String, String) -> Boolean,
  val removeMember: suspend (Group, String) -> Boolean,
  val shares: suspend (String) -> List<Share>?,
  /** Shares a taf (its KIFF agent, its name) with some and stops sharing it with others, behind one confirmation. */
  val setShares: suspend (String, String, Set<Share>, Set<Share>) -> Boolean,
)

/** How often People and groups is read again while it's open, so someone who joins shows without leaving it. */
private const val PEOPLE_REFRESH_MS = 20_000L

/**
 * People and groups, in Settings: the account's groups, each with its people and the tafs it uses. A manager sees the group's
 * work on those tafs; its members use them. KIFF keeps all of it; the app shows what KIFF says, and each change is the
 * person's act behind one confirmation.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PeopleGroupsSheet(state: AppState, actions: PeopleActions, onClose: () -> Unit) {
  val scope = rememberCoroutineScope()
  var loaded by remember { mutableStateOf(false) }
  var naming by remember { mutableStateOf<Group?>(null) }
  var namingNew by remember { mutableStateOf(false) }
  var adding by remember { mutableStateOf<Group?>(null) }
  var deleting by remember { mutableStateOf<Group?>(null) }
  LaunchedEffect(Unit) {
    while (true) {
      actions.refresh()
      loaded = true
      delay(PEOPLE_REFRESH_MS)
    }
  }
  DriveSheet(
    onDismissRequest = onClose,
    sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
    containerColor = Theme.background,
  ) {
    Column(Modifier.fillMaxSize().navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(Words.People.title, style = scaled(28, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.weight(1f))
        // Words, not "+": it makes a group.
        if (state.canManagePeople) {
          Text(Words.People.addGroup, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping { namingNew = true }.padding(top = 8.dp))
        }
        Text(Words.Common.done, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onClose).padding(top = 8.dp))
      }
      Column(
        Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
      ) {
        state.peopleError?.let { Panel { Text(it, style = scaled(14, color = Theme.no)) } }
        state.kiffAccount?.let { account ->
          // A personal account's name is the owner's email, already on screen: the count alone.
          Text((if (account.personal) "" else "${account.name} · ") + Words.People.count(count = state.people.size), style = scaled(14, color = Theme.soft), modifier = Modifier.padding(horizontal = 4.dp))
        }
        // The account's people, when no group KIFF serves holds everyone: with no group, they'd show as a count alone.
        peopleListed(state).takeIf { it.isNotEmpty() }?.let { listed ->
          Panel {
            Text(Words.People.accountPeople, style = scaled(12, color = Theme.dim, mono = true))
            listed.forEach { person ->
              val label = PeopleWords.label(person.subject, state.people)
              Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp).padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
              ) {
                PersonBadge(label)
                Text(label, style = scaled(15, color = Theme.ink), maxLines = 1, modifier = Modifier.weight(1f))
              }
            }
          }
        }
        state.groups.forEach { group ->
          GroupPanel(
            group, state,
            onAdd = { adding = group },
            onRename = { naming = group },
            onDelete = { deleting = group },
            setMember = { subject, role -> scope.launch { actions.setMember(group, subject, role) } },
            removeMember = { subject -> scope.launch { actions.removeMember(group, subject) } },
          )
        }
        if (loaded && state.groups.isEmpty() && state.peopleError == null) Text(Words.People.noGroups, style = scaled(14, color = Theme.dim))
      }
    }
  }
  if (namingNew || naming != null) {
    GroupNameDialog(
      group = naming,
      onClose = { namingNew = false; naming = null },
      onSave = { name -> naming.let { g -> if (g == null) actions.createGroup(name) else actions.renameGroup(g, name) } },
    )
  }
  adding?.let { group -> AddToGroupSheet(group, state, actions, onClose = { adding = null }) }
  deleting?.let { group ->
    DriveAlert(
      onDismissRequest = { deleting = null },
      title = { Text(Words.People.deleteGroupTitle(group.shownName)) },
      text = { Text(Words.People.deleteGroupBody) },
      confirmButton = { TextButton({ deleting = null; scope.launch { actions.deleteGroup(group) } }, Modifier.confirms()) { Text(Words.People.deleteGroupButton(group.shownName), color = Theme.no) } },
      dismissButton = { TextButton({ deleting = null }) { Text(Words.Common.cancel, color = Theme.soft) } },
      containerColor = Theme.panel,
    )
  }
}

/**
 * The account's people, listed on their own in People and groups when no group KIFF serves holds everyone: KIFF's default
 * group (`everyone`) already lists them, so nobody shows twice. Without it, an account with no group showed its people only as
 * a count.
 */
internal fun peopleListed(state: AppState): List<bot.tafs.app.kiff.Person> =
  if (state.groups.any { it.everyone == true }) emptyList() else state.people

/** Whether this person may add someone to [group]: never KIFF's default group, which already holds everyone on the account. */
internal fun mayAddTo(group: Group, state: AppState): Boolean = state.managesGroup(group) && group.everyone != true

/**
 * Whether this person may take [member] out of [group]: never out of KIFF's default group, which is the account itself; people
 * are invited and removed in KIFF.
 */
internal fun mayRemoveFrom(group: Group, member: bot.tafs.app.kiff.GroupMember, state: AppState): Boolean =
  group.everyone != true && (state.canManagePeople || (state.managesGroup(group) && !member.isManager))

/** A group: its name, the tafs it uses, its people (managers first), and its actions for whoever may take them. */
@Composable
private fun GroupPanel(
  group: Group,
  state: AppState,
  onAdd: () -> Unit,
  onRename: () -> Unit,
  onDelete: () -> Unit,
  setMember: (String, String) -> Unit,
  removeMember: (String) -> Unit,
) {
  var menu by remember { mutableStateOf(false) }
  Panel {
    Row(verticalAlignment = Alignment.CenterVertically) {
      Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(group.shownName, style = scaled(16, FontWeight.SemiBold, Theme.ink))
        Text(PeopleWords.uses(group) { agent -> state.taf(agent)?.name }, style = scaled(12, color = Theme.dim))
      }
      if (state.canManagePeople && group.everyone != true) {
        Box {
          Text("•••", style = scaled(16, FontWeight.SemiBold, Theme.soft), modifier = Modifier.heightIn(min = 44.dp).tapping { menu = true }.padding(horizontal = 6.dp, vertical = 8.dp))
          DriveMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
            DropdownMenuItem(text = { Text(Words.People.rename) }, onClick = { menu = false; onRename() })
            DropdownMenuItem(text = { Text(Words.People.delete, color = Theme.no) }, onClick = { menu = false; onDelete() }, modifier = Modifier.confirms())
          }
        }
      }
    }
    PeopleWords.managersFirst(group.members, state.people).forEach { member -> MemberRow(member, group, state, setMember, removeMember) }
    if (mayAddTo(group, state)) {
      Text(Words.People.addSomeone(group.shownName), style = scaled(15, color = Theme.amberText), modifier = Modifier.fillMaxWidth().heightIn(min = 44.dp).tapping(onClick = onAdd).padding(top = 8.dp))
    }
  }
}

@Composable
private fun MemberRow(member: GroupMember, group: Group, state: AppState, setMember: (String, String) -> Unit, removeMember: (String) -> Unit) {
  var menu by remember { mutableStateOf(false) }
  val label = PeopleWords.label(member.subject, state.people)
  // Naming or changing a manager is for whoever manages people (KIFF's members.manage), not for the group's manager; a group's
  // manager removes its members, and removing a manager is for whoever manages people, as KIFF allows.
  val mayRole = state.canManagePeople
  val mayRemove = mayRemoveFrom(group, member, state)
  Box {
    Row(
      Modifier.fillMaxWidth().heightIn(min = 48.dp).tapping(enabled = mayRole || mayRemove) { menu = true }.padding(vertical = 6.dp),
      verticalAlignment = Alignment.CenterVertically,
      horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      PersonBadge(label)
      Column(Modifier.weight(1f)) {
        Text(label, style = scaled(15, color = Theme.ink), maxLines = 1)
        Text(if (member.isManager) Words.People.manager else Words.People.member, style = scaled(12, color = if (member.isManager) Theme.amber else Theme.dim))
      }
    }
    DriveMenu(expanded = menu, onDismissRequest = { menu = false }, containerColor = Theme.panel) {
      if (mayRole) {
        val role = if (member.isManager) "member" else "manager"
        DropdownMenuItem(text = { Text(if (member.isManager) Words.People.makeMember else Words.People.makeManager) }, onClick = { menu = false; setMember(member.subject, role) })
      }
      if (mayRemove) DropdownMenuItem(text = { Text(Words.People.removeFrom(group.shownName), color = Theme.no) }, onClick = { menu = false; removeMember(member.subject) }, modifier = Modifier.confirms())
    }
  }
}

/** A new group's name, or a group's new one. */
@Composable
private fun GroupNameDialog(group: Group?, onClose: () -> Unit, onSave: suspend (String) -> Boolean) {
  val scope = rememberCoroutineScope()
  var name by remember { mutableStateOf(group?.name ?: "") }
  var saving by remember { mutableStateOf(false) }
  val trimmed = name.trim()
  DriveAlert(
    onDismissRequest = onClose,
    title = { Text(if (group == null) Words.People.newGroup else Words.People.renameGroupTitle(group.shownName)) },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Field(name, { name = it }, Words.People.groupNameHint)
        Text(
          if (group == null) Words.People.newGroupHint else Words.People.renameHint,
          style = scaled(13, color = Theme.dim),
        )
      }
    },
    confirmButton = {
      TextButton({ saving = true; scope.launch { val done = onSave(trimmed); saving = false; if (done) onClose() } }, enabled = trimmed.isNotEmpty() && !saving) {
        Text(if (group == null) Words.People.create else Words.Common.save, color = Theme.amber)
      }
    },
    dismissButton = { TextButton(onClose) { Text(Words.Common.cancel, color = Theme.soft) } },
    containerColor = Theme.panel,
  )
}

/** Adds one of the account's people to a group, as a member or its manager. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddToGroupSheet(group: Group, state: AppState, actions: PeopleActions, onClose: () -> Unit) {
  val scope = rememberCoroutineScope()
  var asManager by remember { mutableStateOf(false) }
  val inside = group.members.map { it.subject }.toSet()
  val outside = state.people.filter { it.subject !in inside }
  DriveSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background) {
    Column(Modifier.fillMaxWidth().navigationBarsPadding()) {
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(Words.People.addTo(group.shownName), style = scaled(24, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.weight(1f))
        Text(Words.Common.cancel, style = scaled(17, FontWeight.SemiBold, Theme.amber), modifier = Modifier.heightIn(min = 44.dp).tapping(onClick = onClose).padding(top = 8.dp))
      }
      Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        // Naming a manager is for whoever manages people (KIFF's members.manage).
        if (state.canManagePeople) {
          Panel {
            Row(verticalAlignment = Alignment.CenterVertically) {
              Text(Words.People.asManager, style = scaled(15, color = Theme.ink), modifier = Modifier.weight(1f))
              Switch(checked = asManager, onCheckedChange = { asManager = it }, colors = SwitchDefaults.colors(checkedTrackColor = Theme.ok))
            }
            Text(Words.People.managerExplains, style = scaled(12, color = Theme.dim))
          }
        }
        Panel {
          Text(Words.People.accountPeople, style = scaled(12, color = Theme.dim, mono = true))
          outside.forEach { person ->
            Row(
              Modifier.fillMaxWidth().heightIn(min = 48.dp).tapping {
                scope.launch {
                  val role = if (asManager && state.canManagePeople) "manager" else "member"
                  if (actions.setMember(group, person.subject, role)) onClose()
                }
              }.padding(vertical = 6.dp),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
              PersonBadge(person.label)
              Text(person.label, style = scaled(15, color = Theme.ink), maxLines = 1)
            }
          }
          if (outside.isEmpty()) Text(Words.People.everyoneIn, style = scaled(14, color = Theme.dim))
        }
        state.peopleError?.let { Panel { Text(it, style = scaled(14, color = Theme.no)) } }
      }
    }
  }
}

/** A person's initial in a circle: KIFF names people by email, so it's the email's first letter. */
@Composable
fun PersonBadge(label: String, size: Int = 32) {
  Box(Modifier.size(size.dp).clip(CircleShape).background(Theme.raised), contentAlignment = Alignment.Center) {
    Text(label.take(1).uppercase(), style = scaled(14, FontWeight.SemiBold, Theme.ink))
  }
}
