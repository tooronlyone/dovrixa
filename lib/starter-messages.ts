/** Ready-made first messages for people who do not know what to ask their AI team. */
export type StarterLanguage = "en" | "ur";

export const STARTER_LANGUAGES: Array<{ id: StarterLanguage; label: string }> = [
  { id: "en", label: "English" },
  { id: "ur", label: "Roman Urdu" },
];

type StarterMessage = Record<StarterLanguage, { title: string; text: string }>;

export const STARTER_MESSAGES: StarterMessage[] = [
  {
    en: {
      title: "Start with zero budget",
      text: "I have no experience and my budget is 0. Choose ONE service we can sell online for free, and tell me who to sell it to and at what price. You do the work you can do. Give me only 3 easy steps for today.",
    },
    ur: {
      title: "0 budget se shuru karein",
      text: "Mujhe tajurba nahi aur mera budget 0 hai. EK aisi service chuno jo hum muft me online bech sakein, aur batao kis ko aur kitne me bechni hai. Jo kaam tum kar sakte ho khud karo. Mujhe aaj ke sirf 3 aasan kaam do.",
    },
  },
  {
    en: {
      title: "Grow my business",
      text: "My business is: [write what you sell and where]. Find the biggest problem stopping new customers, and give me a simple plan for this week using free methods first.",
    },
    ur: {
      title: "Mera business barhao",
      text: "Mera business ye hai: [likhein kya bechte hain aur kahan]. Dekho naye customer kyun nahi aa rahe, aur pehle muft tareeqon se is hafte ka aasan plan do.",
    },
  },
  {
    en: {
      title: "Check my idea",
      text: "My idea is: [write your idea]. Tell me honestly if people will pay for it, who else is doing it, what it will cost, and the cheapest way to test it.",
    },
    ur: {
      title: "Mera idea check karo",
      text: "Mera idea ye hai: [apna idea likhein]. Sach batao log is ke paise denge ya nahi, aur kaun ye kaam kar raha hai, kitna kharcha aayega, aur sab se saste me isko test kaise karein.",
    },
  },
  {
    en: {
      title: "Write posts and messages",
      text: "Write 5 social media posts and one message for new customers about: [write your product or service]. Keep the words simple and do not make any false claim. Show me first, do not publish.",
    },
    ur: {
      title: "Posts aur messages likho",
      text: "Is cheez ke liye 5 social media posts aur naye customer ko bhejne wala ek message likho: [apna product ya service likhein]. Alfaz aasan rakho aur koi jhoota dawa mat karo. Pehle mujhe dikhao, khud publish mat karna.",
    },
  },
  {
    en: {
      title: "What should I connect?",
      text: "Check which tools you need for our current work and which are missing. Tell me one by one what to connect, why, whether it is free or paid, and the free alternative.",
    },
    ur: {
      title: "Kya connect karna hai?",
      text: "Dekho hamare kaam ke liye kaun se tools chahiye aur kaun se connect nahi hain. Ek ek kar ke batao kya connect karna hai, kyun, muft hai ya paise lagenge, aur muft alternative kya hai.",
    },
  },
  {
    en: {
      title: "Today's report",
      text: "Give me today's report: what is done, what is stuck, how much was spent, and what you need from me.",
    },
    ur: {
      title: "Aaj ki report",
      text: "Aaj ki report do: kya ho gaya, kya ruka hua hai, kitna kharcha hua, aur mujh se kya chahiye.",
    },
  },
];
