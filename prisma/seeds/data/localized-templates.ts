/**
 * Localized generic privacy request templates (de, fr, es, it, nl, pt, pl).
 *
 * Every template follows the same plain-text, non-guarantee, data-minimisation
 * editorial rules as the English base templates and explicitly marks its
 * translation status in changeNotes so it is never presented as counsel-reviewed.
 */
import type { RequestType } from "@prisma/client";
import type { RequestTemplateSeed } from "./templates";

const CORE_REQUIRED: readonly string[] = [
  "broker.name",
  "identifiers.list",
  "profile.country",
  "profile.fullName",
  "reply.address",
  "request.legalBasis",
  "request.reference",
  "request.type",
  "today",
];

const CORE_OPTIONAL: readonly string[] = ["consent.statement"];

const CLAUSES_BASE = [
  "request-identification",
  "legal-basis",
  "identifier-list",
  "scope-limitation",
  "verification-minimisation",
  "confirmation-request",
  "household-consent-statement",
];

type InitialType =
  | "DELETION"
  | "ACCESS"
  | "CORRECTION"
  | "OBJECTION"
  | "OPT_OUT"
  | "SUPPRESSION"
  | "CONSENT_WITHDRAWAL";

interface LocalizedPackSpec {
  locale: "de" | "fr" | "es" | "it" | "nl" | "pt" | "pl";
  languageName: string;
  greeting: string;
  identifierBlock: string;
  verificationBlock: string;
  footer: string;
  requests: Record<
    InitialType,
    {
      name: string;
      description: string;
      subject: string;
      intro: string;
      closing: string;
    }
  >;
}

const LOCALIZED_PACKS: readonly LocalizedPackSpec[] = [
  {
    locale: "de",
    languageName: "German",
    greeting: "Sehr geehrte Damen und Herren,",
    identifierBlock: `Diese Anfrage betrifft {{profile.fullName}}, wohnhaft in {{profile.country}}. Bitte verwenden Sie die folgenden Angaben ausschließlich zum Auffinden zugehöriger Datensätze und für keinen anderen Zweck.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Bitte prüfen Sie diese Anfrage anhand der oben genannten Angaben. Ausweisdokumente, ein Geburtsdatum oder Finanzdaten stelle ich nicht zur Verfügung, es sei denn, Sie erläutern nachvollziehbar, warum diese für diese konkrete Anfrage zwingend erforderlich sind.",
    footer: `Aktenzeichen: {{request.reference}}
Datum dieser Anfrage: {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Löschanfrage (Deutsch, allgemein)",
        description:
          "Allgemeine deutschsprachige Anfrage auf Löschung personenbezogener Daten.",
        subject: "Datenschutzanfrage (Löschung) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und beantrage die Löschung der zu meiner Person gespeicherten personenbezogenen Daten.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, welche Datensätze gelöscht wurden, welche Angaben aufgrund gesetzlicher Ausnahmen oder Sperrlisten verbleiben und falls keine passenden Daten gefunden wurden.",
      },
      ACCESS: {
        name: "Auskunftsanfrage (Deutsch, allgemein)",
        description:
          "Allgemeine deutschsprachige Anfrage auf Auskunft über gespeicherte Daten.",
        subject: "Datenschutzanfrage (Auskunft) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und bitte um Auskunft darüber, welche personenbezogenen Daten Sie zu meiner Person verarbeiten, aus welchen Quellen diese stammen und an welche Empfänger sie weitergegeben wurden.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, welche Daten gespeichert sind oder dass keine passenden Datensätze vorhanden sind.",
      },
      CORRECTION: {
        name: "Berichtigungsanfrage (Deutsch, allgemein)",
        description:
          "Allgemeine deutschsprachige Anfrage auf Berichtigung unrichtiger Daten.",
        subject: "Datenschutzanfrage (Berichtigung) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und beantrage die Berichtigung unrichtiger oder unvollständiger personenbezogener Daten in Ihren Beständen.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, welche Korrekturen vorgenommen wurden oder welche konkreten Angaben für die Prüfung erforderlich sind.",
      },
      OBJECTION: {
        name: "Widerspruch gegen Verarbeitung (Deutsch, allgemein)",
        description:
          "Allgemeiner deutschsprachiger Widerspruch gegen Datenverarbeitung und Direktwerbung.",
        subject: "Datenschutzanfrage (Widerspruch) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und widerspreche der weiteren Verarbeitung, Profilbildung sowie Nutzung meiner personenbezogenen Daten für Direktwerbung oder Datenhandel.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, dass der Widerspruch umgesetzt wurde und welche Verarbeitung eingestellt wurde.",
      },
      OPT_OUT: {
        name: "Widerspruch gegen Verkauf/Weitergabe (Deutsch, allgemein)",
        description:
          "Allgemeine deutschsprachige Opt-out-Anfrage gegen Verkauf und Weitergabe.",
        subject: "Datenschutzanfrage (Opt-out) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und beantrage den Ausschluss vom Verkauf, von der Weitergabe und von der Nutzung meiner personenbezogenen Daten für zielgerichtete Werbung.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, dass der Ausschluss umgesetzt wurde.",
      },
      SUPPRESSION: {
        name: "Sperrantrag / Unterdrückung (Deutsch, allgemein)",
        description:
          "Allgemeine deutschsprachige Anfrage auf Aufnahme in eine Sperrliste.",
        subject: "Datenschutzanfrage (Sperrung) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und beantrage die Sperrung meiner Angaben für öffentliche Einträge, Marketinglisten und die weitere Weitergabe.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, dass die Sperrung eingerichtet wurde und nur das erforderliche Minimum zur Sperrung gespeichert bleibt.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Widerruf einer Einwilligung (Deutsch, allgemein)",
        description: "Allgemeiner deutschsprachiger Widerruf erteilter Einwilligungen.",
        subject: "Datenschutzanfrage (Widerruf) – Aktenzeichen {{request.reference}}",
        intro:
          "hiermit reiche ich bei {{broker.name}} eine Anfrage vom Typ {{request.type}} ein und widerrufe sämtliche zuvor erteilten Einwilligungen zur Verarbeitung oder Weitergabe meiner personenbezogenen Daten.\n\nRechtsgrundlage: {{request.legalBasis}}",
        closing:
          "Bitte senden Sie Ihre Antwort an {{reply.address}} und bestätigen Sie schriftlich, dass der Widerruf vermerkt und die auf Einwilligung beruhende Verarbeitung beendet wurde.",
      },
    },
  },
  {
    locale: "fr",
    languageName: "French",
    greeting: "Madame, Monsieur,",
    identifierBlock: `Cette demande concerne {{profile.fullName}}, résidant dans le pays suivant : {{profile.country}}. Veuillez utiliser les identifiants ci-dessous uniquement pour localiser les dossiers correspondants et à aucune autre fin.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Veuillez vérifier cette demande à l'aide des identifiants ci-dessus. Je ne fournis pas de pièce d'identité, de date de naissance ni de données financières, sauf si vous expliquez précisément pourquoi cela est strictement nécessaire pour cette demande.",
    footer: `Référence : {{request.reference}}
Date de cette demande : {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Demande d'effacement (Français, générique)",
        description:
          "Modèle générique en français pour demander l'effacement de données personnelles.",
        subject:
          "Demande de protection des données (Effacement) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de demander l'effacement des données personnelles que vous détenez me concernant.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit les données effacées, celles éventuellement conservées au titre d'une obligation légale ou d'une liste d'opposition, ou l'absence de dossier correspondant.",
      },
      ACCESS: {
        name: "Demande d'accès (Français, générique)",
        description:
          "Modèle générique en français pour demander l'accès aux données personnelles.",
        subject: "Demande de protection des données (Accès) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de connaître les données personnelles que vous détenez me concernant, leurs sources et les destinataires auxquels elles ont été communiquées.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit les données détenues ou l'absence de dossier correspondant.",
      },
      CORRECTION: {
        name: "Demande de rectification (Français, générique)",
        description:
          "Modèle générique en français pour demander la rectification de données inexactes.",
        subject:
          "Demande de protection des données (Rectification) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de demander la rectification des données personnelles inexactes ou incomplètes vous concernant.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit les rectifications effectuées ou les éléments précis nécessaires pour traiter cette demande.",
      },
      OBJECTION: {
        name: "Demande d'opposition (Français, générique)",
        description:
          "Modèle générique en français pour s'opposer au traitement ou à la prospection.",
        subject:
          "Demande de protection des données (Opposition) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de m'opposer au traitement, au profilage et à l'utilisation de mes données personnelles à des fins de prospection ou de courtage de données.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit que mon opposition a bien été enregistrée et quels traitements ont cessé.",
      },
      OPT_OUT: {
        name: "Demande de retrait / opt-out (Français, générique)",
        description:
          "Modèle générique en français pour refuser la vente ou le partage de données.",
        subject:
          "Demande de protection des données (Opt-out) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de refuser la vente, le partage et l'utilisation de mes données personnelles pour la publicité ciblée.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit que ce retrait a été appliqué.",
      },
      SUPPRESSION: {
        name: "Demande de suppression / liste d'exclusion (Français, générique)",
        description:
          "Modèle générique en français pour demander l'inscription sur une liste d'exclusion.",
        subject:
          "Demande de protection des données (Exclusion) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de demander l'exclusion de mes coordonnées des répertoires publics, listes marketing et diffusions futures.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit l'application de cette exclusion et que seul le minimum strict est conservé pour éviter toute réinscription.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Retrait de consentement (Français, générique)",
        description:
          "Modèle générique en français pour retirer un consentement au traitement.",
        subject:
          "Demande de protection des données (Retrait de consentement) — Réf. {{request.reference}}",
        intro:
          "Je vous adresse une demande de type {{request.type}} auprès de {{broker.name}} afin de retirer tout consentement précédemment donné pour le traitement ou le partage de mes données personnelles.\n\nBase juridique : {{request.legalBasis}}",
        closing:
          "Veuillez répondre à {{reply.address}} et confirmer par écrit que ce retrait de consentement a été pris en compte.",
      },
    },
  },
  {
    locale: "es",
    languageName: "Spanish",
    greeting: "Estimado equipo de privacidad:",
    identifierBlock: `Esta solicitud se refiere a {{profile.fullName}}, residente en {{profile.country}}. Utilice los siguientes identificadores únicamente para localizar los registros correspondientes y para ningún otro fin.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Verifique esta solicitud con los identificadores anteriores. No facilito documentos de identidad, fecha de nacimiento ni datos financieros salvo que expliquen por qué son estrictamente necesarios para esta solicitud concreta.",
    footer: `Referencia: {{request.reference}}
Fecha de esta solicitud: {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Solicitud de supresión (Español, genérico)",
        description:
          "Plantilla genérica en español para solicitar la supresión de datos personales.",
        subject: "Solicitud de privacidad (Supresión) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para pedir la supresión de los datos personales que conservan sobre mí.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito qué registros se han eliminado, cuáles se conservan por excepción legal o lista de exclusión, o si no existen datos coincidentes.",
      },
      ACCESS: {
        name: "Solicitud de acceso (Español, genérico)",
        description:
          "Plantilla genérica en español para solicitar acceso a datos personales.",
        subject: "Solicitud de privacidad (Acceso) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para conocer qué datos personales conservan sobre mí, sus fuentes y los destinatarios con los que se han compartido.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito los datos conservados o que no disponen de registros coincidentes.",
      },
      CORRECTION: {
        name: "Solicitud de rectificación (Español, genérico)",
        description:
          "Plantilla genérica en español para solicitar la rectificación de datos.",
        subject: "Solicitud de privacidad (Rectificación) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para solicitar la rectificación de datos personales inexactos o incompletos.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito qué correcciones se han realizado.",
      },
      OBJECTION: {
        name: "Solicitud de oposición (Español, genérico)",
        description:
          "Plantilla genérica en español para oponerse al tratamiento de datos.",
        subject: "Solicitud de privacidad (Oposición) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para oponerme al tratamiento, elaboración de perfiles y uso de mis datos personales con fines comerciales o de intermediación de datos.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito que mi oposición ha sido registrada y aplicada.",
      },
      OPT_OUT: {
        name: "Solicitud de exclusión / opt-out (Español, genérico)",
        description:
          "Plantilla genérica en español para excluirse de la venta o cesión de datos.",
        subject: "Solicitud de privacidad (Opt-out) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para solicitar la exclusión de la venta, cesión y uso de mis datos personales para publicidad dirigida.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito que la exclusión ha sido aplicada.",
      },
      SUPPRESSION: {
        name: "Solicitud de lista de exclusión (Español, genérico)",
        description:
          "Plantilla genérica en español para suprimir un perfil o incluirlo en lista de exclusión.",
        subject: "Solicitud de privacidad (Exclusión) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para excluir mis datos de directorios públicos, listas comerciales y futuras cesiones.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito que la exclusión está activa.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Retirada de consentimiento (Español, genérico)",
        description:
          "Plantilla genérica en español para retirar el consentimiento de tratamiento.",
        subject:
          "Solicitud de privacidad (Retirada de consentimiento) — Ref. {{request.reference}}",
        intro:
          "Presento ante {{broker.name}} una solicitud de tipo {{request.type}} para retirar cualquier consentimiento otorgado anteriormente para el tratamiento o cesión de mis datos personales.\n\nBase jurídica: {{request.legalBasis}}",
        closing:
          "Por favor, respondan a {{reply.address}} y confirmen por escrito que la retirada de consentimiento se ha aplicado.",
      },
    },
  },
  {
    locale: "it",
    languageName: "Italian",
    greeting: "Gentile team privacy,",
    identifierBlock: `Questa richiesta riguarda {{profile.fullName}}, residente in {{profile.country}}. Utilizzate gli identificativi seguenti esclusivamente per individuare i record corrispondenti e per nessun altro scopo.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Verificate questa richiesta utilizzando gli identificativi sopra indicati. Non fornisco documenti di identità, data di nascita o dati finanziari, salvo che spieghiate perché siano strettamente necessari per questa specifica richiesta.",
    footer: `Riferimento: {{request.reference}}
Data della richiesta: {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Richiesta di cancellazione (Italiano, generico)",
        description:
          "Modello generico in italiano per richiedere la cancellazione dei dati personali.",
        subject: "Richiesta privacy (Cancellazione) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per chiedere la cancellazione dei dati personali che detenete sul mio conto.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto quali dati sono stati cancellati, quali eventualmente conservati per obbligo di legge o lista di esclusione, oppure l'assenza di record corrispondenti.",
      },
      ACCESS: {
        name: "Richiesta di accesso (Italiano, generico)",
        description:
          "Modello generico in italiano per richiedere l'accesso ai dati personali.",
        subject: "Richiesta privacy (Accesso) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per conoscere i dati personali trattati sul mio conto, le relative fonti e i destinatari cui sono stati comunicati.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto i dati conservati oppure l'assenza di record corrispondenti.",
      },
      CORRECTION: {
        name: "Richiesta di rettifica (Italiano, generico)",
        description:
          "Modello generico in italiano per richiedere la rettifica dei dati personali.",
        subject: "Richiesta privacy (Rettifica) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per chiedere la rettifica di dati personali inesatti o incompleti.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto le rettifiche effettuate.",
      },
      OBJECTION: {
        name: "Opposizione al trattamento (Italiano, generico)",
        description:
          "Modello generico in italiano per opporsi al trattamento o al marketing diretto.",
        subject: "Richiesta privacy (Opposizione) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per oppormi al trattamento, alla profilazione e all'utilizzo dei miei dati personali per marketing diretto o intermediazione dati.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto che l'opposizione è stata applicata.",
      },
      OPT_OUT: {
        name: "Richiesta di opt-out (Italiano, generico)",
        description:
          "Modello generico in italiano per opporsi alla vendita o condivisione dei dati.",
        subject: "Richiesta privacy (Opt-out) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per chiedere l'esclusione dalla vendita, condivisione e uso dei miei dati personali per pubblicità mirata.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto l'avvenuta esclusione.",
      },
      SUPPRESSION: {
        name: "Richiesta di soppressione / esclusione (Italiano, generico)",
        description:
          "Modello generico in italiano per l'inserimento in lista di esclusione.",
        subject: "Richiesta privacy (Esclusione) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per chiedere l'esclusione dei miei dati da elenchi pubblici, liste marketing e future condivisioni.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto l'avvenuta esclusione.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Revoca del consenso (Italiano, generico)",
        description:
          "Modello generico in italiano per revocare il consenso al trattamento.",
        subject: "Richiesta privacy (Revoca del consenso) — Rif. {{request.reference}}",
        intro:
          "Presento a {{broker.name}} una richiesta di tipo {{request.type}} per revocare qualsiasi consenso precedentemente prestato al trattamento o alla condivisione dei miei dati personali.\n\nBase giuridica: {{request.legalBasis}}",
        closing:
          "Vi prego di rispondere a {{reply.address}} e di confermare per iscritto l'avvenuta revoca del consenso.",
      },
    },
  },
  {
    locale: "nl",
    languageName: "Dutch",
    greeting: "Geachte privacyafdeling,",
    identifierBlock: `Dit verzoek betreft {{profile.fullName}}, woonachtig in {{profile.country}}. Gebruik de onderstaande gegevens uitsluitend om overeenkomende vermeldingen te vinden en voor geen enkel ander doel.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Verifieer dit verzoek aan de hand van bovenstaande gegevens. Ik verstrek geen identiteitsbewijs, geboortedatum of financiële gegevens tenzij u duidelijk toelicht waarom dat voor dit specifieke verzoek strikt noodzakelijk is.",
    footer: `Referentie: {{request.reference}}
Datum van dit verzoek: {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Verwijderingsverzoek (Nederlands, algemeen)",
        description: "Algemeen Nederlandstalig verzoek om gegevenswissing.",
        subject: "Privacyverzoek (Verwijdering) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in om de persoonsgegevens die u over mij bewaart te verwijderen.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk welke gegevens zijn verwijderd, welke eventueel worden bewaard vanwege een wettelijke uitzondering of blokkeerlijst, of dat er geen gegevens zijn gevonden.",
      },
      ACCESS: {
        name: "Inzageverzoek (Nederlands, algemeen)",
        description: "Algemeen Nederlandstalig verzoek om inzage in persoonsgegevens.",
        subject: "Privacyverzoek (Inzage) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in om inzage in de persoonsgegevens die u over mij verwerkt, de bronnen daarvan en de ontvangers met wie deze zijn gedeeld.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk welke gegevens worden verwerkt of dat er geen overeenkomende gegevens aanwezig zijn.",
      },
      CORRECTION: {
        name: "Rectificatieverzoek (Nederlands, algemeen)",
        description:
          "Algemeen Nederlandstalig verzoek om rectificatie van persoonsgegevens.",
        subject: "Privacyverzoek (Rectificatie) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in om onjuiste of onvolledige persoonsgegevens te corrigeren.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk welke correcties zijn doorgevoerd.",
      },
      OBJECTION: {
        name: "Bezwaar tegen verwerking (Nederlands, algemeen)",
        description:
          "Algemeen Nederlandstalig bezwaar tegen gegevensverwerking en direct marketing.",
        subject: "Privacyverzoek (Bezwaar) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in en maak ik bezwaar tegen verdere verwerking, profilering en gebruik van mijn persoonsgegevens voor direct marketing of gegevenshandel.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk dat mijn bezwaar is verwerkt.",
      },
      OPT_OUT: {
        name: "Opt-outverzoek (Nederlands, algemeen)",
        description:
          "Algemeen Nederlandstalig verzoek om uitsluiting van verkoop of deling van gegevens.",
        subject: "Privacyverzoek (Opt-out) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in om mij uit te sluiten van verkoop, deling en gebruik van mijn persoonsgegevens voor gerichte reclame.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk dat de uitsluiting is toegepast.",
      },
      SUPPRESSION: {
        name: "Blokkeringsverzoek (Nederlands, algemeen)",
        description:
          "Algemeen Nederlandstalig verzoek om plaatsing op een blokkeerlijst.",
        subject: "Privacyverzoek (Blokkering) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in om mijn gegevens te blokkeren voor openbare vermeldingen, marketinglijsten en verdere doorgifte.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk dat de blokkering actief is.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Intrekking toestemming (Nederlands, algemeen)",
        description: "Algemeen Nederlandstalig verzoek om intrekking van toestemming.",
        subject: "Privacyverzoek (Intrekking toestemming) — Ref. {{request.reference}}",
        intro:
          "Hierbij dien ik bij {{broker.name}} een verzoek van het type {{request.type}} in om elke eerder verleende toestemming voor de verwerking of deling van mijn persoonsgegevens in te trekken.\n\nRechtsgrondslag: {{request.legalBasis}}",
        closing:
          "Stuur uw reactie naar {{reply.address}} en bevestig schriftelijk dat de intrekking is verwerkt.",
      },
    },
  },
  {
    locale: "pt",
    languageName: "Portuguese",
    greeting: "Prezados responsáveis pela privacidade,",
    identifierBlock: `Este pedido refere-se a {{profile.fullName}}, residente em {{profile.country}}. Utilize os identificadores abaixo apenas para localizar registos correspondentes e para nenhuma outra finalidade.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Por favor, verifique este pedido com os identificadores acima. Não forneço documentos de identificação, data de nascimento nem dados financeiros, salvo se explicar claramente por que razão são estritamente necessários para este pedido específico.",
    footer: `Referência: {{request.reference}}
Data deste pedido: {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Pedido de eliminação (Português, genérico)",
        description:
          "Modelo genérico em português para solicitar a eliminação de dados pessoais.",
        subject: "Pedido de privacidade (Eliminação) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} solicitando a eliminação dos dados pessoais que mantém a meu respeito.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito quais dados foram eliminados, quais eventualmente permanecem por exceção legal ou lista de supressão, ou se não foram encontrados registos.",
      },
      ACCESS: {
        name: "Pedido de acesso (Português, genérico)",
        description:
          "Modelo genérico em português para solicitar acesso a dados pessoais.",
        subject: "Pedido de privacidade (Acesso) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} solicitando acesso aos dados pessoais que trata a meu respeito, respetivas fontes e destinatários com quem foram partilhados.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito os dados mantidos ou que não existem registos correspondentes.",
      },
      CORRECTION: {
        name: "Pedido de retificação (Português, genérico)",
        description:
          "Modelo genérico em português para solicitar a correção de dados pessoais.",
        subject: "Pedido de privacidade (Retificação) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} solicitando a retificação de dados pessoais inexatos ou incompletos.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito quais correções foram aplicadas.",
      },
      OBJECTION: {
        name: "Pedido de oposição (Português, genérico)",
        description: "Modelo genérico em português para se opor ao tratamento de dados.",
        subject: "Pedido de privacidade (Oposição) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} para me opor ao tratamento, definição de perfis e utilização dos meus dados pessoais para marketing direto ou intermediação de dados.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito que a oposição foi registada e aplicada.",
      },
      OPT_OUT: {
        name: "Pedido de exclusão / opt-out (Português, genérico)",
        description:
          "Modelo genérico em português para recusar a venda ou partilha de dados.",
        subject: "Pedido de privacidade (Opt-out) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} solicitando a exclusão da venda, partilha e utilização dos meus dados pessoais para publicidade direcionada.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito que a exclusão foi aplicada.",
      },
      SUPPRESSION: {
        name: "Pedido de supressão / lista de exclusão (Português, genérico)",
        description: "Modelo genérico em português para inclusão em lista de supressão.",
        subject: "Pedido de privacidade (Supressão) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} solicitando a supressão dos meus dados de diretórios públicos, listas de marketing e partilhas futuras.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito que a supressão está ativa.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Revogação de consentimento (Português, genérico)",
        description:
          "Modelo genérico em português para revogar o consentimento de tratamento.",
        subject:
          "Pedido de privacidade (Revogação de consentimento) — Ref. {{request.reference}}",
        intro:
          "Apresento à {{broker.name}} um pedido do tipo {{request.type}} para revogar qualquer consentimento anteriormente dado para o tratamento ou partilha dos meus dados pessoais.\n\nBase legal: {{request.legalBasis}}",
        closing:
          "Por favor, responda para {{reply.address}} e confirme por escrito que a revogação de consentimento foi aplicada.",
      },
    },
  },
  {
    locale: "pl",
    languageName: "Polish",
    greeting: "Szanowni Państwo,",
    identifierBlock: `Niniejszy wniosek dotyczy osoby: {{profile.fullName}}, zamieszkałej w kraju: {{profile.country}}. Proszę wykorzystać poniższe dane wyłącznie w celu odnalezienia powiązanych rekordów i w żadnym innym celu.

{{identifiers.list}}

{{consent.statement}}`,
    verificationBlock:
      "Proszę zweryfikować ten wniosek na podstawie powyższych danych. Nie przekazuję dokumentów tożsamości, daty urodzenia ani danych finansowych, chyba że wyjaśnią Państwo, dlaczego są one ściśle niezbędne do realizacji tego konkretnego wniosku.",
    footer: `Numer referencyjny: {{request.reference}}
Data wniosku: {{today}}

{{profile.fullName}}`,
    requests: {
      DELETION: {
        name: "Wniosek o usunięcie danych (Polski, ogólny)",
        description: "Ogólny polskojęzyczny wzór wniosku o usunięcie danych osobowych.",
        subject: "Wniosek o ochronę danych (Usunięcie) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} o usunięcie posiadanych przez Państwa moich danych osobowych.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie, które dane zostały usunięte, które pozostają ze względu na wyjątek prawny lub listę wykluczeń, albo że nie znaleziono pasujących rekordów.",
      },
      ACCESS: {
        name: "Wniosek o dostęp do danych (Polski, ogólny)",
        description: "Ogólny polskojęzyczny wzór wniosku o dostęp do danych osobowych.",
        subject: "Wniosek o ochronę danych (Dostęp) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} o informację, jakie moje dane osobowe Państwo przetwarzają, z jakich źródeł one pochodzą oraz jakim odbiorcom zostały udostępnione.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie zakresu przetwarzanych danych lub braku pasujących rekordów.",
      },
      CORRECTION: {
        name: "Wniosek o sprostowanie danych (Polski, ogólny)",
        description:
          "Ogólny polskojęzyczny wzór wniosku o sprostowanie danych osobowych.",
        subject: "Wniosek o ochronę danych (Sprostowanie) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} o sprostowanie nieprawidłowych lub niekompletnych danych osobowych.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie wprowadzonych poprawek.",
      },
      OBJECTION: {
        name: "Sprzeciw wobec przetwarzania (Polski, ogólny)",
        description:
          "Ogólny polskojęzyczny wzór sprzeciwu wobec przetwarzania i marketingu bezpośredniego.",
        subject: "Wniosek o ochronę danych (Sprzeciw) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} i wnoszę sprzeciw wobec dalszego przetwarzania, profilowania oraz wykorzystywania moich danych osobowych w celach marketingu bezpośredniego lub obrotu danymi.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie uwzględnienia sprzeciwu.",
      },
      OPT_OUT: {
        name: "Wniosek o rezygnację / opt-out (Polski, ogólny)",
        description:
          "Ogólny polskojęzyczny wzór wniosku o wyłączenie ze sprzedaży lub udostępniania danych.",
        subject: "Wniosek o ochronę danych (Opt-out) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} o wyłączenie moich danych osobowych ze sprzedaży, udostępniania oraz wykorzystywania w reklamie ukierunkowanej.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie zastosowania wyłączenia.",
      },
      SUPPRESSION: {
        name: "Wniosek o umieszczenie na liście wykluczeń (Polski, ogólny)",
        description: "Ogólny polskojęzyczny wzór wniosku o blokadę/wykluczenie profilu.",
        subject: "Wniosek o ochronę danych (Wykluczenie) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} o wykluczenie moich danych z publicznych katalogów, list marketingowych i przyszłego udostępniania.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie objęcia danych wykluczeniem.",
      },
      CONSENT_WITHDRAWAL: {
        name: "Wycofanie zgody (Polski, ogólny)",
        description:
          "Ogólny polskojęzyczny wzór wycofania zgody na przetwarzanie danych.",
        subject:
          "Wniosek o ochronę danych (Wycofanie zgody) — Ref. {{request.reference}}",
        intro:
          "Składam do {{broker.name}} wniosek typu {{request.type}} w celu wycofania wszelkich wcześniej udzielonych zgód na przetwarzanie lub udostępnianie moich danych osobowych.\n\nPodstawa prawna: {{request.legalBasis}}",
        closing:
          "Proszę o odpowiedź na adres {{reply.address}} oraz pisemne potwierdzenie odnotowania wycofania zgody.",
      },
    },
  },
];

const INITIAL_TYPES: readonly InitialType[] = [
  "DELETION",
  "ACCESS",
  "CORRECTION",
  "OBJECTION",
  "OPT_OUT",
  "SUPPRESSION",
  "CONSENT_WITHDRAWAL",
];

const TYPE_KEY_SEGMENT: Record<InitialType, string> = {
  DELETION: "deletion",
  ACCESS: "access",
  CORRECTION: "correction",
  OBJECTION: "objection",
  OPT_OUT: "opt-out",
  SUPPRESSION: "suppression",
  CONSENT_WITHDRAWAL: "consent-withdrawal",
};

export function createLocalizedGenericTemplates(): RequestTemplateSeed[] {
  const templates: RequestTemplateSeed[] = [];
  for (const pack of LOCALIZED_PACKS) {
    for (const requestType of INITIAL_TYPES) {
      const spec = pack.requests[requestType];
      const bodyTemplate = [
        pack.greeting,
        spec.intro,
        pack.identifierBlock,
        pack.verificationBlock,
        spec.closing,
        pack.footer,
      ].join("\n\n");

      templates.push({
        key: `generic.${TYPE_KEY_SEGMENT[requestType]}.${pack.locale}`,
        name: spec.name,
        description: spec.description,
        requestType: requestType as RequestType,
        channel: "EMAIL",
        isActive: true,
        clauses: CLAUSES_BASE,
        version: {
          version: 1,
          status: "PUBLISHED",
          subjectTemplate: spec.subject,
          bodyTemplate,
          requiredVariables: [...CORE_REQUIRED].sort(),
          optionalVariables: [...CORE_OPTIONAL].sort(),
          locale: pack.locale,
          changeNotes: `2026-12-18: ${pack.languageName} localized template (unreviewed translation; not independently reviewed by local legal counsel).`,
        },
      });
    }
  }
  return templates;
}
