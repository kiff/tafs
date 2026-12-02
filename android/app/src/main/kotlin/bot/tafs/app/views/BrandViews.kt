package bot.tafs.app.views

import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import bot.tafs.app.design.LocalBiometry
import bot.tafs.app.design.Theme
import bot.tafs.app.design.scaled
import bot.tafs.app.design.tapping
import bot.tafs.app.drive.DriveSheet
import bot.tafs.app.drive.confirms
import bot.tafs.app.drive.driveTyped
import bot.tafs.app.kiff.Brand
import bot.tafs.app.kiff.BrandCheck
import bot.tafs.app.kiff.BrandPreview
import bot.tafs.app.kiff.CloudError
import bot.tafs.app.kiff.UploadedLogo
import bot.tafs.app.model.ErrorWords
import bot.tafs.app.model.Words
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

const val BRAND_EDIT = "brand.edit"
const val BRAND_NONE = "brand.none"
const val BRAND_UNREAD = "brand.unread"
const val BRAND_LOGO = "brand.logo"
const val BRAND_SIGNED = "brand.signed"
const val BRAND_EDIT_LINE = "brand.edit-line"
const val BRAND_CHECK = "brand.check"
const val BRAND_LINK_ADD = "brand.link-add"
const val BRAND_FOOTER_ADD = "brand.footer-add"
const val BRAND_SIGN_LOGO = "brand.sign-logo"
const val BRAND_SIGN_LINK = "brand.sign-link"
const val BRAND_SIGN_HOST = "brand.sign-host"
const val BRAND_SIGN_PROMPT = "brand.sign-prompt"
const val BRAND_SIGN_APPROVE = "brand.sign-approve"
const val SETTINGS_BRAND = "settings.brand"
const val BRAND_RESHAPE = "brand.reshape"
const val BRAND_WHERE = "brand.where"
const val BRAND_SLOT = "brand.slot"
const val BRAND_PREVIEW = "brand.preview"
const val BRAND_PREVIEW_VIEW = "brand.preview-view"

/**
 * The kit's fields as the owner types them, before tafs cloud checks them (`POST /v1/brand/check`). Never signed as typed: the sign
 * sheet draws tafs cloud's normalised `signed_form`, and that is what's hashed and signed. As the iPhone's `BrandDraft`.
 */
data class BrandDraft(
  val name: String = "",
  val signature: String = "",
  val legalName: String = "",
  val registry: String = "",
  val address: String = "",
  val vat: String = "",
  /** Each footer line, by language code. */
  val footer: Map<String, String> = emptyMap(),
  val accent: String = "",
  val ink: String = "",
  /** The named links (shape 2), each as typed, "" for none. */
  val website: String = "",
  val privacy: String = "",
  val terms: String = "",
  val support: String = "",
  val supportEmail: String = "",
  val otherLabel: String = "",
  val otherUrl: String = "",
  /** The logo by the SHA-256 tafs cloud gave it, "" for none. */
  val logoSha256: String = "",
) {
  /** The fields as `POST /v1/brand/check` takes them: tafs cloud checks and normalises them, and keeps nothing. */
  val fields: JsonObject get() = Brand.form(name, signature, Brand.Company(legalName, registry, address, vat), footer, accent, ink, links, logoSha256)

  /**
   * The named links as `/check` and `/preview` take them (shape 2): a slot only when typed, and `other` when either half is, so
   * a half-typed one is sent for tafs cloud's words to refuse rather than dropped here.
   */
  val links: JsonObject
    get() = JsonObject(buildMap {
      listOf("website" to website, "privacy" to privacy, "terms" to terms, "support" to support, "support_email" to supportEmail)
        .forEach { (k, v) -> if (v.isNotEmpty()) put(k, JsonPrimitive(v)) }
      if (otherLabel.isNotEmpty() || otherUrl.isNotEmpty()) put("other", JsonObject(mapOf("label" to JsonPrimitive(otherLabel), "url" to JsonPrimitive(otherUrl))))
    })

  companion object {
    /** From the signed kit, as read ([Brand.Kit.readable]: drawn == signed), or empty for a first kit. */
    fun of(kit: Brand.Kit?): BrandDraft = kit?.let {
      // A shape 1 kit's links (a list) don't fit the named slots: they start empty, and words.reshape says to sign again.
      val s = it.slots
      BrandDraft(it.name, it.signature, it.company.legalName, it.company.registry, it.company.address, it.company.vat, it.footer,
        it.accent, it.ink, s?.website?.url ?: "", s?.privacy?.url ?: "", s?.terms?.url ?: "", s?.support?.url ?: "",
        s?.supportEmail?.address ?: "", s?.other?.label ?: "", s?.other?.url ?: "", it.logo?.sha256 ?: "")
    } ?: BrandDraft()
  }
}

/** Approve is offered only for a check that's [BrandCheck.signable], whose logo (if any) is drawn from verified bytes. */
internal fun brandApprovable(check: BrandCheck, logoVerified: Boolean, busy: Boolean): Boolean = !busy && check.signable && logoVerified

/** tafs cloud's words for a refusal, as it sent them (`brand_*`), else the error's own line. */
internal fun brandRefusalLine(e: Throwable): String = (e as? CloudError)?.let { it.words ?: it.message } ?: ErrorWords.of(e)

/** A kit colour as Compose draws it, or none for any shape but `#rrggbb`. */
private fun swatch(hex: String): Color? = Brand.colour(hex)?.let { Color(0xFF000000.toInt() or it) }

/** The signed logo as drawn: only from bytes that hash to [sha256], here as well as where they were read, never other bytes. */
private fun signedLogo(bytes: ByteArray?, sha256: String): ImageBitmap? =
  bytes?.takeIf { Brand.logoMatches(it, sha256) }?.let { runCatching { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() }.getOrNull() }

/** The Brand row in Account: shown once tafs cloud's read gives its title, with the signed kit's sender name. */
@Composable
internal fun BrandAccountRow(brand: Brand?, onOpen: () -> Unit) {
  val title = brand?.words?.title ?: return
  Row(
    Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(SETTINGS_BRAND).tapping(onClick = onOpen).padding(horizontal = 12.dp),
    horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically,
  ) {
    Text(title, style = scaled(16, color = Theme.ink))
    brand.kit?.let { Text(it.name, style = scaled(16, color = Theme.dim), modifier = Modifier.padding(start = 8.dp)) }
  }
}

/**
 * Account › Brand (docs/android-app.md, docs/api.md): the account's signed brand kit as tafs cloud reads it, changed and signed
 * from here, as the iPhone's `BrandView`, `BrandEditView` and `BrandSignSheet`. Every label, heading and line is tafs cloud's
 * ([Brand.Words]); only Approve, Cancel and the fingerprint line are the app's own, as on every signing screen. What's drawn is
 * exactly what was signed ([Brand.Kit.readable]); the sign step draws tafs cloud's `signed_form`, never what was typed, and offers
 * Approve only for a check this phone rebuilt and tied to its form ([BrandCheck.signable]), with its logo drawn from verified bytes.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BrandSheet(
  brand: Brand?,
  canManage: Boolean,
  load: suspend () -> Unit,
  check: suspend (JsonObject) -> BrandCheck?,
  upload: suspend (ByteArray) -> UploadedLogo,
  logo: suspend (String) -> ByteArray?,
  sign: suspend (BrandCheck) -> Brand,
  onClose: () -> Unit,
  /** tafs cloud's preview of the draft as real mail; required, so its refusals are always tafs cloud's own words. */
  preview: suspend (JsonObject) -> BrandPreview,
) {
  var editing by remember { mutableStateOf(false) }
  var signing by remember { mutableStateOf<BrandCheck?>(null) }
  LaunchedEffect(Unit) { load() }
  DriveSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true), containerColor = Theme.background) {
    Column(Modifier.fillMaxWidth().fillMaxHeight(0.92f).navigationBarsPadding()) {
      val w = brand?.words ?: Brand.Words()
      Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(if (editing) w.actions["edit"] ?: w.title.orEmpty() else w.title.orEmpty(), style = scaled(24, FontWeight.Bold, Theme.ink, display = true), modifier = Modifier.weight(1f))
        TextButton({ if (signing != null) signing = null else if (editing) editing = false else onClose() }) {
          Text(if (editing || signing != null) Words.Common.cancel else Words.Common.done, color = Theme.amberText)
        }
      }
      Box(Modifier.weight(1f)) {
        when {
          brand == null -> Unit
          signing != null -> BrandSign(signing!!, w, logo, sign = sign, onSigned = { signing = null; editing = false })
          editing -> BrandEdit(brand, check, upload, preview, onCheck = { signing = it })
          else -> BrandRead(brand, canManage, logo, onEdit = { editing = true })
        }
      }
    }
  }
}

@Composable
private fun BrandSection(title: String?, content: @Composable () -> Unit) {
  Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
    if (!title.isNullOrEmpty()) Text(title.uppercase(), style = scaled(12, color = Theme.dim, mono = true), modifier = Modifier.padding(horizontal = 4.dp))
    val shape = RoundedCornerShape(14.dp)
    Column(Modifier.fillMaxWidth().clip(shape).background(Theme.panel).border(BorderStroke(1.dp, Theme.line), shape).padding(vertical = 4.dp)) { content() }
  }
}

@Composable
private fun BrandRow(label: String?, value: String?, mono: Boolean = false) {
  if (value.isNullOrEmpty()) return
  Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
    Text(label.orEmpty(), style = scaled(13, color = Theme.dim))
    Text(value, style = scaled(16, color = Theme.ink, mono = mono))
  }
}

@Composable
private fun ColourRow(label: String?, hex: String) {
  Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(label.orEmpty(), style = scaled(16, color = Theme.ink), modifier = Modifier.weight(1f))
    swatch(hex)?.let { Box(Modifier.size(20.dp).clip(RoundedCornerShape(4.dp)).background(it).border(BorderStroke(1.dp, Theme.line), RoundedCornerShape(4.dp))) }
    Text(hex, style = scaled(14, color = Theme.soft, mono = true))
  }
}

/** The signed kit as read: drawn only when [Brand.Kit.readable], else tafs cloud's line for a kit it can't show, or for none. */
@Composable
private fun BrandRead(brand: Brand, canManage: Boolean, logo: suspend (String) -> ByteArray?, onEdit: () -> Unit) {
  val w = brand.words
  val kit = brand.kit
  // The logo, once its bytes are read and hash to the signed `logo_sha256`; never another picture.
  var picture by remember(kit?.logo?.sha256) { mutableStateOf<ImageBitmap?>(null) }
  LaunchedEffect(kit?.logo?.sha256) { picture = kit?.logo?.sha256?.let { signedLogo(logo(it), it) } }
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    // Changing and signing the kit: for the people who manage the account's tafs, in tafs cloud's words.
    if (canManage) w.actions["edit"]?.let { edit ->
      BrandSection(null) {
        Text(edit, style = scaled(16, color = Theme.amberText), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(BRAND_EDIT).tapping(onClick = onEdit).padding(horizontal = 12.dp, vertical = 12.dp))
      }
    }
    if (kit != null) {
      // Signed with a list of links (shape 1) on a screen built for named ones: drawn as signed, and tafs cloud says to sign again.
      if (kit.shape == 1) w.reshape?.let { BrandSection(null) { Text(it, style = scaled(14, color = Theme.amberText), modifier = Modifier.padding(12.dp).testTag(BRAND_RESHAPE)) } }
      BrandSection(null) {
        if (kit.logo != null) picture?.let {
          Image(it, w.fields["logo"], Modifier.padding(12.dp).heightIn(max = 96.dp).testTag(BRAND_LOGO))
        }
        BrandRow(w.fields["name"], kit.name)
        BrandRow(w.fields["signature"], kit.signature)
        kit.signedWords?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp).testTag(BRAND_SIGNED)) }
      }
      BrandSection(null) {
        BrandRow(w.fields["legal_name"], kit.company.legalName)
        BrandRow(w.fields["registry"], kit.company.registry)
        BrandRow(w.fields["address"], kit.company.address)
        BrandRow(w.fields["vat"], kit.company.vat)
      }
      // Every language's footer, since the signature covers them all.
      BrandSection(w.fields["footer"]) { kit.footer.keys.sorted().forEach { lang -> BrandRow(lang, kit.footer[lang]) } }
      BrandSection(null) {
        ColourRow(w.fields["accent"], kit.accent)
        ColourRow(w.fields["ink"], kit.ink)
      }
      // Each link by its label and the host its signed URL names, in ASCII: never another form of it.
      if (kit.links.isNotEmpty()) BrandSection(w.fields["links"]) {
        kit.links.forEach { BrandRow(it.label, it.hostAscii, mono = true) }
        w.help["links"]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp)) }
      }
      // Named links, each by its name in tafs cloud's words and its host in ASCII (the support email as its address).
      kit.slots?.takeIf { it.pages.isNotEmpty() || it.supportEmail != null || it.other != null }?.let { slots ->
        BrandSection(w.fields["links"]) {
          slots.pages.forEach { (slot, page) -> BrandRow(w.slots[slot] ?: slot, page.hostAscii, mono = true) }
          slots.supportEmail?.let { BrandRow(w.slots["support_email"] ?: "support_email", it.address, mono = true) }
          slots.other?.let { BrandRow(it.label, it.hostAscii, mono = true) }
        }
      }
    } else {
      val line = if (brand.kitUnread) w.unread else w.none
      if (line != null) BrandSection(null) {
        Text(line, style = scaled(15, color = if (brand.kitUnread) Theme.no else Theme.soft),
          modifier = Modifier.padding(12.dp).testTag(if (brand.kitUnread) BRAND_UNREAD else BRAND_NONE))
      }
    }
  }
}

/** The kit as the owner types it, checked by tafs cloud before anything is signed. */
@Composable
private fun BrandEdit(brand: Brand, check: suspend (JsonObject) -> BrandCheck?, upload: suspend (ByteArray) -> UploadedLogo, preview: suspend (JsonObject) -> BrandPreview, onCheck: (BrandCheck) -> Unit) {
  val w = brand.words
  val scope = rememberCoroutineScope()
  val context = LocalContext.current
  var draft by remember(brand.kit?.kitSha256) { mutableStateOf(BrandDraft.of(brand.kit)) }
  var busy by remember { mutableStateOf(false) }
  // tafs cloud's words for why a check or an upload was refused, or that nothing could be signed.
  var line by remember { mutableStateOf<String?>(null) }
  var addingFooter by remember { mutableStateOf(false) }
  var previewing by remember { mutableStateOf<BrandPreview?>(null) }
  previewing?.let { BrandPreviewDialog(it, w) { previewing = null } }
  @Composable
  fun where(key: String) = w.where[key]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp).testTag("$BRAND_WHERE.$key")) }
  val pick = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
    if (uri == null) return@rememberLauncherForActivityResult
    busy = true
    line = null
    scope.launch {
      try {
        // Read no more than tafs cloud takes, and one byte over so its own words say it's too big.
        val cap = (brand.limits.logoMaxBytes ?: 1_048_576) + 1
        val bytes = context.contentResolver.openInputStream(uri)?.use { it.readNBytesCompat(cap) } ?: return@launch
        // tafs cloud reads the bytes, refuses what it doesn't take in its own words, and draws the logo again as a PNG.
        draft = draft.copy(logoSha256 = upload(bytes).sha256)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        line = brandRefusalLine(e)
      } finally {
        busy = false
      }
    }
  }
  @Composable
  fun field(key: String, value: String, keyboard: KeyboardType = KeyboardType.Text, onChange: (String) -> Unit) {
    OutlinedTextField(value, driveTyped(onChange), label = { Text(w.fields[key].orEmpty()) }, singleLine = key != "address",
      keyboardOptions = KeyboardOptions(keyboardType = keyboard), modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("brand.field.$key"))
  }
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    BrandSection(null) {
      field("name", draft.name) { draft = draft.copy(name = it) }
      w.help["name"]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp)) }
      where("name")
      field("signature", draft.signature) { draft = draft.copy(signature = it) }
      where("signature")
      Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(w.fields["logo"].orEmpty(), style = scaled(16, color = Theme.ink), modifier = Modifier.weight(1f))
        val media = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
        if (draft.logoSha256.isEmpty()) {
          w.actions["logo_add"]?.let { Text(it, style = scaled(15, color = Theme.amberText), modifier = Modifier.tapping(enabled = !busy) { pick.launch(media) }.padding(6.dp)) }
        } else {
          w.actions["logo_change"]?.let { Text(it, style = scaled(15, color = Theme.amberText), modifier = Modifier.tapping(enabled = !busy) { pick.launch(media) }.padding(6.dp)) }
          w.actions["logo_remove"]?.let { Text(it, style = scaled(15, color = Theme.no), modifier = Modifier.tapping(enabled = !busy) { draft = draft.copy(logoSha256 = "") }.padding(6.dp)) }
        }
      }
      w.help["logo"]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)) }
      where("logo")
    }
    BrandSection(null) {
      field("legal_name", draft.legalName) { draft = draft.copy(legalName = it) }
      field("registry", draft.registry) { draft = draft.copy(registry = it) }
      field("address", draft.address) { draft = draft.copy(address = it) }
      field("vat", draft.vat) { draft = draft.copy(vat = it) }
      where("company")
    }
    BrandSection(w.fields["footer"]) {
      where("footer")
      draft.footer.keys.sorted().forEach { lang ->
        OutlinedTextField(draft.footer[lang].orEmpty(), driveTyped({ v -> draft = draft.copy(footer = draft.footer + (lang to v)) }), label = { Text(lang) },
          modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("brand.footer.$lang"))
      }
      val unused = brand.limits.languages.filter { it !in draft.footer }
      w.actions["footer_add"]?.takeIf { unused.isNotEmpty() }?.let { add ->
        Box {
          Text(add, style = scaled(15, color = Theme.amberText), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag(BRAND_FOOTER_ADD).tapping { addingFooter = true }.padding(12.dp))
          bot.tafs.app.drive.DriveMenu(expanded = addingFooter, onDismissRequest = { addingFooter = false }, containerColor = Theme.panel) {
            unused.forEach { lang -> DropdownMenuItem({ Text(lang) }, { draft = draft.copy(footer = draft.footer + (lang to "")); addingFooter = false }) }
          }
        }
      }
    }
    BrandSection(null) {
      ColourField(w.fields["accent"].orEmpty(), "accent", draft.accent) { draft = draft.copy(accent = it) }
      where("accent")
      ColourField(w.fields["ink"].orEmpty(), "ink", draft.ink) { draft = draft.copy(ink = it) }
      where("ink")
    }
    // The named links, each its own field in tafs cloud's words, with where it shows in the mail.
    BrandSection(w.fields["links"]) {
      @Composable
      fun slot(key: String, value: String, keyboard: KeyboardType, onChange: (String) -> Unit) {
        OutlinedTextField(value, driveTyped(onChange), label = { Text(w.slots[key] ?: key) }, singleLine = true,
          keyboardOptions = KeyboardOptions(keyboardType = keyboard), modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("$BRAND_SLOT.$key"))
        w.whereSlots[key]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp)) }
      }
      slot("website", draft.website, KeyboardType.Uri) { draft = draft.copy(website = it) }
      slot("privacy", draft.privacy, KeyboardType.Uri) { draft = draft.copy(privacy = it) }
      slot("terms", draft.terms, KeyboardType.Uri) { draft = draft.copy(terms = it) }
      slot("support", draft.support, KeyboardType.Uri) { draft = draft.copy(support = it) }
      slot("support_email", draft.supportEmail, KeyboardType.Email) { draft = draft.copy(supportEmail = it) }
      // The one link the owner names: its label, then its URL.
      OutlinedTextField(draft.otherLabel, driveTyped({ draft = draft.copy(otherLabel = it) }), label = { Text(w.slots["other"] ?: "other") }, singleLine = true,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("$BRAND_SLOT.other.label"))
      OutlinedTextField(draft.otherUrl, driveTyped({ draft = draft.copy(otherUrl = it) }), label = { Text("https://") }, singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri), modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).testTag("$BRAND_SLOT.other.url"))
      w.whereSlots["other"]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 12.dp)) }
      w.help["links"]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(12.dp)) }
    }
    // How the mail will look: tafs cloud draws the draft as real mail, never kept or sent.
    w.previewTitle?.let { title ->
      bot.tafs.app.design.OutlineButton(title, onClick = {
        busy = true
        line = null
        scope.launch {
          try {
            previewing = preview(draft.fields)
          } catch (e: CancellationException) {
            throw e
          } catch (e: Exception) {
            line = brandRefusalLine(e)
          } finally {
            busy = false
          }
        }
      }, modifier = Modifier.fillMaxWidth().testTag(BRAND_PREVIEW), enabled = !busy)
    }
    line?.let { Text(it, style = scaled(14, color = Theme.no), modifier = Modifier.padding(horizontal = 4.dp).testTag(BRAND_EDIT_LINE)) }
    w.actions["check"]?.let { label ->
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        bot.tafs.app.design.PrimaryButton(label, onClick = {
          busy = true
          line = null
          scope.launch {
            try {
              val answer = check(draft.fields)
              // A check the phone can't rebuild, or whose prompt or hosts aren't its form's: nothing is offered to sign.
              if (answer == null || !answer.signable) line = w.checkUnread else onCheck(answer)
            } catch (e: CancellationException) {
              throw e
            } catch (e: Exception) {
              line = brandRefusalLine(e)
            } finally {
              busy = false
            }
          }
        }, modifier = Modifier.fillMaxWidth().testTag(BRAND_CHECK), enabled = !busy)
        w.help["sign"]?.let { Text(it, style = scaled(13, color = Theme.dim), modifier = Modifier.padding(horizontal = 4.dp)) }
      }
    }
  }
}

/**
 * What a brand kit's signature covers, drawn from tafs cloud's `signed_form` (never what was typed), before the fingerprint: the
 * sender, signature and company lines, the logo itself (verified against `logo_sha256`), the colours, every link by its label and
 * URL, every language's footer, the hosts the mail will link to (ASCII), and tafs cloud's prompt, word for word.
 */
@Composable
private fun BrandSign(check: BrandCheck, w: Brand.Words, logo: suspend (String) -> ByteArray?, sign: suspend (BrandCheck) -> Brand, onSigned: () -> Unit) {
  val scope = rememberCoroutineScope()
  var busy by remember { mutableStateOf(false) }
  var line by remember { mutableStateOf<String?>(null) }
  // The signed logo, drawn only once its bytes hash to the form's `logo_sha256`; no logo is verified as it is.
  var picture by remember(check.logoSha256) { mutableStateOf<ImageBitmap?>(null) }
  var logoVerified by remember(check.logoSha256) { mutableStateOf(check.logoSha256 == null) }
  LaunchedEffect(check.logoSha256) {
    val sha = check.logoSha256 ?: return@LaunchedEffect
    val image = signedLogo(logo(sha), sha)
    picture = image
    logoVerified = image != null
  }
  Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    BrandSection(w.signHeading) {
      listOf("name", "signature", "legal_name", "registry", "address", "vat", "accent", "ink").forEach { BrandRow(w.fields[it], check.line(it)) }
      // The logo itself, as signed: drawn only from bytes that hash to `logo_sha256`, never its hash alone.
      if (check.logoSha256 != null) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp)) {
          Text(w.fields["logo"].orEmpty(), style = scaled(13, color = Theme.dim))
          picture?.let { Image(it, w.fields["logo"], Modifier.heightIn(max = 64.dp).testTag(BRAND_SIGN_LOGO)) }
        }
      }
    }
    // Every signed named link, by its name (or the other link's label) and its URL or address, as it goes into each mail.
    if (check.slotLinks.isNotEmpty()) BrandSection(w.fields["links"]) {
      check.slotLinks.forEach { (slot, label, value) ->
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).testTag(BRAND_SIGN_LINK)) {
          Text(label ?: w.slots[slot] ?: slot, style = scaled(15, color = Theme.ink))
          Text(value, style = scaled(13, color = Theme.soft, mono = true))
        }
      }
    }
    // Every signed link, by its label and URL, as it goes into each mail.
    if (check.links.isNotEmpty()) BrandSection(w.fields["links"]) {
      check.links.forEach { (label, url) ->
        Column(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp).testTag(BRAND_SIGN_LINK)) {
          Text(label, style = scaled(15, color = Theme.ink))
          Text(url, style = scaled(13, color = Theme.soft, mono = true))
        }
      }
    }
    // The signature covers every language's footer, so each is listed.
    BrandSection(w.signFooters) { check.footers.forEach { (lang, text) -> BrandRow(lang, text) } }
    if (check.hostsAscii.isNotEmpty()) BrandSection(w.signHosts) {
      check.hostsAscii.forEach { Text(it, style = scaled(15, color = Theme.ink, mono = true), modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp).testTag(BRAND_SIGN_HOST)) }
    }
    Text(check.prompt, style = scaled(15, FontWeight.SemiBold, Theme.ink), modifier = Modifier.padding(horizontal = 4.dp).testTag(BRAND_SIGN_PROMPT))
    line?.let { Text(it, style = scaled(14, color = Theme.no), modifier = Modifier.padding(horizontal = 4.dp)) }
    val biometry = LocalBiometry.current
    ApprovalGate {
    bot.tafs.app.design.PrimaryButton(
      if (busy) Words.Approval.approving else Words.Approval.approveWith(biometry),
      onClick = {
        busy = true
        line = null
        scope.launch {
          try {
            sign(check)
            onSigned()
          } catch (e: CancellationException) {
            throw e
          } catch (e: bot.tafs.app.signing.PromptClosed) {
            // The fingerprint closed: nothing was sent, and the sheet stays as it was.
          } catch (e: Exception) {
            line = brandRefusalLine(e)
          } finally {
            busy = false
          }
        }
      },
      modifier = Modifier.fillMaxWidth().confirms().testTag(BRAND_SIGN_APPROVE),
      enabled = brandApprovable(check, logoVerified, busy),
    )
    }
  }
}

const val BRAND_SWATCH = "brand.swatch"
const val BRAND_PICKER = "brand.picker"

/**
 * A kit colour: its hex field, and beside it a swatch that opens a picker (hue, saturation, brightness), as the iPhone's
 * `ColorPicker` and the Mac's colour panel. Picking writes `#rrggbb`, lowercase, into the same field, so what tafs cloud checks
 * and the owner signs is the hex drawn, never a value the picker holds on its own. The field stays editable.
 */
@Composable
private fun ColourField(label: String, key: String, value: String, onChange: (String) -> Unit) {
  var picking by remember { mutableStateOf(false) }
  Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
    OutlinedTextField(value, driveTyped(onChange), label = { Text(label) }, singleLine = true, modifier = Modifier.weight(1f).testTag("brand.field.$key"))
    val shape = RoundedCornerShape(10.dp)
    Box(
      Modifier.size(48.dp).clip(shape).background(swatch(value.lowercase()) ?: Theme.raised).border(BorderStroke(1.dp, Theme.line), shape)
        .testTag("$BRAND_SWATCH.$key").tapping { picking = true },
    )
  }
  if (picking) ColourPicker(label, value, onPick = { onChange(it); picking = false }, onClose = { picking = false })
}

/** The picker: hue, saturation and brightness, with the colour and its hex as they'll be written. */
@Composable
private fun ColourPicker(label: String, start: String, onPick: (String) -> Unit, onClose: () -> Unit) {
  val hsv = remember(start) { hsvOf(start) }
  var h by remember { mutableStateOf(hsv[0]) }
  var s by remember { mutableStateOf(hsv[1]) }
  var v by remember { mutableStateOf(hsv[2]) }
  val hex = hexOf(h, s, v)
  bot.tafs.app.drive.DriveAlert(
    onDismissRequest = onClose,
    confirmButton = { TextButton({ onPick(hex) }, Modifier.testTag("$BRAND_PICKER.done")) { Text(Words.Common.done, color = Theme.amberText) } },
    dismissButton = { TextButton(onClose) { Text(Words.Common.cancel, color = Theme.soft) } },
    title = { Text(label) },
    text = {
      Column(Modifier.testTag(BRAND_PICKER), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
          Box(Modifier.size(48.dp).clip(RoundedCornerShape(10.dp)).background(swatch(hex) ?: Theme.raised).border(BorderStroke(1.dp, Theme.line), RoundedCornerShape(10.dp)))
          Text(hex, style = scaled(18, color = Theme.ink, mono = true))
        }
        // Hue over a rainbow, then saturation and brightness over this hue's own range.
        GradientSlider(h / 360f, (0..6).map { swatch(hexOf(it * 60f, 1f, 1f))!! }) { h = it * 360f }
        GradientSlider(s, listOf(swatch(hexOf(h, 0f, v))!!, swatch(hexOf(h, 1f, v))!!)) { s = it }
        GradientSlider(v, listOf(Color.Black, swatch(hexOf(h, s, 1f))!!)) { v = it }
      }
    },
  )
}

@Composable
private fun GradientSlider(value: Float, stops: List<Color>, onChange: (Float) -> Unit) {
  Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
    Box(Modifier.fillMaxWidth().padding(horizontal = 10.dp).height(10.dp).clip(RoundedCornerShape(5.dp))
      .background(androidx.compose.ui.graphics.Brush.horizontalGradient(stops)))
    androidx.compose.material3.Slider(value, onChange, colors = androidx.compose.material3.SliderDefaults.colors(
      activeTrackColor = Color.Transparent, inactiveTrackColor = Color.Transparent, thumbColor = Theme.ink))
  }
}

/** A `#rrggbb` as hue (0–360), saturation and value (0–1); a mid grey for any other shape, so the picker opens somewhere. */
internal fun hsvOf(hex: String): FloatArray {
  val c = Brand.colour(hex) ?: return floatArrayOf(0f, 0f, 0.5f)
  val r = (c shr 16 and 0xff) / 255f; val g = (c shr 8 and 0xff) / 255f; val b = (c and 0xff) / 255f
  val max = maxOf(r, g, b); val min = minOf(r, g, b); val d = max - min
  val h = when {
    d == 0f -> 0f
    max == r -> 60f * (((g - b) / d) % 6f)
    max == g -> 60f * ((b - r) / d + 2f)
    else -> 60f * ((r - g) / d + 4f)
  }.let { if (it < 0f) it + 360f else it }
  return floatArrayOf(h, if (max == 0f) 0f else d / max, max)
}

/** Hue, saturation and value as `#rrggbb`, lowercase: what the field holds and tafs cloud checks. */
internal fun hexOf(h: Float, s: Float, v: Float): String {
  val hh = ((h % 360f) + 360f) % 360f
  val c = v.coerceIn(0f, 1f) * s.coerceIn(0f, 1f)
  val x = c * (1 - kotlin.math.abs((hh / 60f) % 2f - 1))
  val m = v.coerceIn(0f, 1f) - c
  val (r, g, b) = when ((hh / 60f).toInt()) {
    0 -> Triple(c, x, 0f); 1 -> Triple(x, c, 0f); 2 -> Triple(0f, c, x)
    3 -> Triple(0f, x, c); 4 -> Triple(x, 0f, c); else -> Triple(c, 0f, x)
  }
  fun byte(f: Float) = kotlin.math.round((f + m) * 255f).toInt().coerceIn(0, 255)
  return "#%02x%02x%02x".format(byte(r), byte(g), byte(b))
}

/**
 * The draft as tafs cloud draws it as real mail (`POST /v1/brand/preview`): the reply a customer gets, in a web view that runs no
 * script, loads nothing from the network or from files, and opens no link, so the HTML can only draw. The logo is a `data:` image
 * of this account's own upload, inlined by tafs cloud. Never kept or sent.
 */
@Composable
private fun BrandPreviewDialog(preview: BrandPreview, w: Brand.Words, onClose: () -> Unit) {
  bot.tafs.app.drive.DriveAlert(
    onDismissRequest = onClose,
    confirmButton = { TextButton(onClose) { Text(Words.Common.done, color = Theme.amberText) } },
    title = { w.previewTitle?.let { Text(it) } },
    text = {
      Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        w.previewNote?.let { Text(it, style = scaled(13, color = Theme.dim)) }
        androidx.compose.ui.viewinterop.AndroidView(
          factory = { previewWebView(it, preview.replyHtml) },
          modifier = Modifier.fillMaxWidth().height(420.dp).testTag(BRAND_PREVIEW_VIEW),
        )
      }
    },
  )
}

/** A web view that can only draw [html]: no script, no network or file loads, and every navigation refused. */
internal fun previewWebView(context: android.content.Context, html: String): android.webkit.WebView =
  android.webkit.WebView(context).apply {
    settings.javaScriptEnabled = false
    settings.blockNetworkLoads = true
    settings.allowFileAccess = false
    settings.allowContentAccess = false
    webViewClient = object : android.webkit.WebViewClient() {
      override fun shouldOverrideUrlLoading(view: android.webkit.WebView?, request: android.webkit.WebResourceRequest?): Boolean = true
    }
    loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
  }

/** Reads at most [max] bytes (InputStream.readNBytes is API 33; the app runs from API 30). */
private fun java.io.InputStream.readNBytesCompat(max: Int): ByteArray {
  val out = java.io.ByteArrayOutputStream()
  val buffer = ByteArray(16 * 1024)
  while (out.size() < max) {
    val n = read(buffer, 0, minOf(buffer.size, max - out.size()))
    if (n < 0) break
    out.write(buffer, 0, n)
  }
  return out.toByteArray()
}
