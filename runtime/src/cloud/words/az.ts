import type { Words } from "./en.js";

/** tafs cloud's words in Azerbaijani: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const az: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read.
  ai_consent_title: "Məlumatlarınız və süni intellekt",
  ai_consent_lines: ["tafs Coach və taf-larınız üçün Anthropic-in Claude süni intellektindən istifadə edir.","Onu bizim üçün Anthropic və ya subprosessorlar səhifəmizdəki bulud provayderlərindən biri işlədir. O səhifə hansı olduğunu və harada işlədiyini göstərir.","Coach və taf-larınız süni intellekt agentləridir: yazdıqlarını süni intellekt yaradır və səhv ola bilər. Bir taf-ın şirkətinizdən kənara göndərdiyi mesajda onu süni intellekt agentinin yazdığı bildirilir.","Ona nə göndərilir: Coach-a və taf-larınıza yazdıqlarınız, əlavə etdiyiniz fayllar, qoşulmuş tətbiqlərinizin işləyən taf-a qaytardıqları və Coach tətbiqdə sizə kömək edərkən ekranınızda olanlar.","Heç vaxt nə göndərilmir: qoşulmuş tətbiqlərinizin istifadə etdiyi parollar və açarlar, yaxud barmaq iziniz.","Onu hansı şirkət işlədirsə, göndərilənlərdən cavab vermək üçün istifadə edir və onları 30 gün ərzində silir; onlar həmin şirkətin istifadə qaydalarını pozan kimi işarələnərsə və ya qanun saxlanmalarını tələb edərsə, istisnadır.","Siz icazə verənədək heç nə göndərilmir. İcazəni Hesab bölməsində geri götürə bilərsiniz."],
  ai_consent_now_anthropic: "Hazırda: birbaşa Anthropic, ABŞ-da və digər ölkələrdə.",
  ai_consent_now_bedrock: "Hazırda: Amazon Web Services, Aİ-də.",
  ai_consent_now_vertex: "Hazırda: Google Cloud, Aİ-də; sui-istifadə yoxlamaları üçün bunları Anthropic ilə paylaşa bilər.",
  ai_consent_now_foundry: "Hazırda: Microsoft Azure, Aİ-də; məlumatları Anthropic emal edir.",
  ai_consent_allow: "İcazə verin",
  ai_consent_not_now: "İndi yox",
  ai_consent_withdraw: "Ləğv edin",
  ai_consent_given: "Süni intellekt istifadəsi: icazə verilib",
  ai_consent_needed: "Əvvəlcə süni intellektin istifadəsinə icazə verin: Coach və taf-larınızın cavab vermək üçün buna ehtiyacı var.",
  ai_consent_paused_no_one: "Fasilədədir: bu taf-ın işləmələri üçün hələ heç kim süni intellektin istifadəsinə icazə verməyib. taf-ları idarə edən kimsə Hesab bölməsində icazə verən kimi davam edəcək.",
  ai_consent_paused_not_given: "Fasilədədir: bu taf-ın işləmələri üçün süni intellektin istifadəsinə icazə geri götürülüb. Yenidən icazə veriləndə və ya taf-ları idarə edən kimsə onu öz üzərinə götürəndə davam edəcək.",
  ai_consent_paused_left: "Fasilədədir: işləmələrinin süni intellekt razılığından istifadə etdiyi şəxs artıq hesabda deyil. taf-ları idarə edən kimsə onu öz üzərinə götürəndə davam edəcək.",
};
