import type { Words } from "./en.js";

/** tafs cloud's words in Nepali: a partial language (index.ts, PARTIAL_LANGUAGES) until every line is written. */
export const ne: Partial<Words> = {
  // The AI-data consent (en.ts, docs/accounts.md "Your data and the AI"), written before any other line: no one allows AI
  // use in words they can't read. kiff.dev's Privacy page quotes the seven lines "in these words", word for word
  // (/<lang>/privacy, "ai-in-tafs", lines 1 and 2 joined): the page follows the app, so change one only with the other.
  ai_consent_title: "तपाईंको डेटा र AI",
  ai_consent_lines: ["tafs ले Coach र तपाईंका taf हरूका लागि Anthropic को Claude AI प्रयोग गर्छ।","यसलाई हाम्रा लागि Anthropic वा हाम्रो सबप्रोसेसर पेजमा भएका क्लाउड प्रदायकमध्ये कुनै एकले चलाउँछ। कुन र कहाँ भन्ने त्यो पेजले बताउँछ।","Coach र तपाईंका taf हरू AI एजेन्ट हुन्: तिनले लेखेको कुरा AI ले बनाएको हुन्छ र गलत हुन सक्छ। Taf ले तपाईंको कम्पनीबाहिर पठाएको सन्देशले AI एजेन्टले लेखेको भनेर बताउँछ।","त्यसलाई के पठाइन्छ: तपाईंले Coach र आफ्ना taf हरूलाई लेख्नुभएको कुरा, तपाईंले जोड्ने फाइलहरू, तपाईंका जोडिएका एपले taf लाई काम गर्दा फर्काउने कुरा, र Coach ले तपाईंलाई एपमा मद्दत गर्दा तपाईंको स्क्रिनमा के छ।","के कहिल्यै पठाइँदैन: तपाईंका जोडिएका एपले प्रयोग गर्ने पासवर्ड र कुञ्जी, वा तपाईंको औँठाछाप।","यसलाई चलाउने कम्पनीले यसलाई जवाफ दिन प्रयोग गर्छ र 30 दिनभित्र मेटाउँछ, यदि त्यो कम्पनीको प्रयोग नियम उल्लङ्घन गरेको भनी चिन्ह लगाइएको छैन वा कानूनले राख्न आवश्यक बनाएको छैन भने।","तपाईंले अनुमति नदिँदासम्म केही पठाइँदैन। तपाईं खातामा फिर्ता लिन सक्नुहुन्छ।"],
  ai_consent_now_anthropic: "अहिले: Anthropic आफैँ, संयुक्त राज्य अमेरिका र अन्य देशहरूमा।",
  ai_consent_now_bedrock: "अहिले: Amazon Web Services, EU मा।",
  ai_consent_now_vertex: "अहिले: Google Cloud, EU मा, जसले दुरुपयोग जाँचका लागि यसलाई Anthropic सँग साझा गर्न सक्छ।",
  ai_consent_now_foundry: "अहिले: Microsoft Azure, EU मा, र Anthropic ले यसलाई प्रशोधन गर्छ।",
  ai_consent_allow: "अनुमति दिनुहोस्",
  ai_consent_not_now: "अहिले होइन",
  ai_consent_withdraw: "फिर्ता लिनुहोस्",
  ai_consent_given: "AI प्रयोग: अनुमति दिइएको",
  ai_consent_needed: "पहिले AI प्रयोगलाई अनुमति दिनुहोस्: जवाफ दिन Coach र तपाईंका taf लाई यो चाहिन्छ।",
  ai_consent_paused_no_one: "पज गरिएको: यो taf का रनहरूका लागि अहिलेसम्म कसैले AI प्रयोगलाई अनुमति दिएको छैन। taf व्यवस्थापन गर्ने कसैले खातामा अनुमति दिनेबित्तिकै यो जारी रहन्छ।",
  ai_consent_paused_not_given: "पज गरिएको: यो taf का रनहरूका लागि AI प्रयोगको अनुमति फिर्ता लिइयो। फेरि अनुमति दिइनेबित्तिकै, वा taf व्यवस्थापन गर्ने कसैले यसको जिम्मा लिनेबित्तिकै यो जारी रहन्छ।",
  ai_consent_paused_left: "पज गरिएको: जसको AI सहमति यसका रनहरूले प्रयोग गर्थे, ती व्यक्ति अब खातामा छैनन्। taf व्यवस्थापन गर्ने कसैले यसको जिम्मा लिनेबित्तिकै यो जारी रहन्छ।",
};
