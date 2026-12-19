-- DIRNEX Seed Data (Public & CMS Content)

INSERT OR REPLACE INTO settings (
  id, company_name, tagline, city, phone, logo_url,
  hero_height, hero_position, card_image_height, card_image_fit, card_image_position, about_image_height,
  seo_title, seo_description, footer_description, footer_copyright
) VALUES (
  1,
  'DIRNEX',
  'Building & Development',
  'Lubumbashi, RDC',
  '+243 904 856 530 / +243 977 764 411',
  'assets/images/dirnex.JPG',
  '560px',
  'center center',
  '230px',
  'cover',
  'center center',
  '380px',
  'DIRNEX | Bâtiment, rénovation et solutions techniques',
  'DIRNEX conçoit, construit et rénove des projets de qualité en bâtiment, électricité, plomberie et maintenance à Lubumbashi, en RDC.',
  'Des solutions fiables et durables pour la construction, la rénovation et les services techniques.',
  '© 2026 DIRNEX | Tous droits réservés'
);

DELETE FROM cms_blocks;
INSERT INTO cms_blocks (page_id, block_key, label, field_type, value, sort_order) VALUES
  -- ACCUEIL (home)
  ('home', 'heroTitle', 'Titre principal (Hero)', 'text', 'Construire aujourd’hui, penser demain.', 1),
  ('home', 'heroSubtitle', 'Sous-titre (Hero)', 'textarea', 'Nous accompagnons particuliers et entreprises dans la réalisation de projets durables, performants et parfaitement adaptés à leurs besoins.', 2),
  ('home', 'heroImage', 'Image de fond (Bannière)', 'image', 'assets/images/6.jpg', 3),
  ('home', 'heroPrimaryBtn', 'Bouton principal', 'text', 'Découvrir nos réalisations', 4),
  ('home', 'heroSecondaryBtn', 'Bouton secondaire', 'text', 'Parler à un expert', 5),
  ('home', 'aboutHeading', 'Titre section Présentation', 'text', 'Des solutions techniques et constructives sur mesure.', 6),
  ('home', 'aboutText', 'Texte section Présentation', 'textarea', 'Chez DIRNEX, nous concevons et réalisons des bâtiments durables, des rénovations soignées et des installations techniques fiables. Notre équipe réunit rigueur d’ingénierie, écoute client et exécution maîtrisée.', 7),
  ('home', 'servicesHeading', 'Titre section Expertises', 'text', 'Un accompagnement complet de la conception à la maintenance.', 8),
  ('home', 'domainsHeading', 'Titre Domaines', 'text', 'Des corps de métier complémentaires réunis sous un même toit.', 9),
  ('home', 'ctaHeading', 'Titre Appel à l’action', 'text', 'Parlons de votre chantier, votre rénovation ou vos besoins techniques.', 10),
  ('home', 'ctaBtn', 'Bouton Appel à l’action', 'text', 'Demander un devis gratuit', 11),
  ('home', 'aboutCard1Image', 'Image carte expertise', 'image', 'assets/images/1.jpg', 12),
  ('home', 'aboutCard2Image', 'Image carte engagement', 'image', 'assets/images/5.jpg', 13),

  -- À PROPOS (about)
  ('about', 'heroTitle', 'Phrase d’accueil principale', 'text', 'Bienvenue chez DIRNEX, là où vos projets prennent vie.', 1),
  ('about', 'aboutHeading', 'Titre de présentation', 'text', 'Nous créons des espaces durables, fonctionnels et adaptés à vos ambitions.', 2),
  ('about', 'aboutP1', 'Paragraphe 1', 'textarea', 'DIRNEX vous accueille et vous accompagne dans tous vos projets de bâtiment, de rénovation, d’électricité, de plomberie et de services techniques. Nous transformons vos idées en réalisations concrètes, pensées pour votre confort et votre sérénité.', 3),
  ('about', 'aboutP2', 'Paragraphe 2', 'textarea', 'Notre approche repose sur l’écoute attentive de vos besoins, la maîtrise technique et le respect de vos délais. Chaque espace que nous bâtissons est conçu pour durer et valoriser votre patrimoine.', 4),
  ('about', 'aboutBtn', 'Bouton d’action', 'text', 'Parler à notre équipe', 5),
  ('about', 'valuesHeading', 'Titre Valeurs', 'text', 'Des engagements clairs pour un travail de confiance.', 6),
  ('about', 'aboutImage', 'Image principale À propos', 'image', 'assets/images/dirnex.JPG', 7),

  -- SERVICES (services)
  ('services', 'heroTitle', 'Titre principal', 'text', 'Des services techniques complets, du gros œuvre aux finitions.', 1),
  ('services', 'introHeading', 'Titre d’introduction', 'text', 'Six pôles d’expertise pour répondre à chaque besoin.', 2),
  ('services', 'ctaHeading', 'Titre Appel à l’action', 'text', 'Vous avez un projet précis ou besoin d’un diagnostic technique ?', 3),

  -- RÉALISATIONS (realisations)
  ('realisations', 'heroTitle', 'Titre principal', 'text', 'Des réalisations concrètes qui témoignent de notre exigence.', 1),
  ('realisations', 'introHeading', 'Titre galerie', 'text', 'Projets livrés et chantiers en cours.', 2),

  -- NOTRE MÉTHODE (methode)
  ('methode', 'heroTitle', 'Titre principal', 'text', 'Une méthode structurée pour livrer sans mauvaise surprise.', 1),
  ('methode', 'introHeading', 'Titre étapes', 'text', 'De l’écoute initiale à la remise des clés.', 2),
  ('methode', 'step1Title', 'Étape 1 — Titre', 'text', '1. Écoute & étude technique', 3),
  ('methode', 'step1Desc', 'Étape 1 — Description', 'textarea', 'Analyse de votre besoin, visite sur site, relevés et définition précise du cahier des charges.', 4),
  ('methode', 'step2Title', 'Étape 2 — Titre', 'text', '2. Conception & chiffrage transparent', 5),
  ('methode', 'step2Desc', 'Étape 2 — Description', 'textarea', 'Élaboration des plans, choix des matériaux adaptés et remise d’un devis détaillé avec planning.', 6),
  ('methode', 'step3Title', 'Étape 3 — Titre', 'text', '3. Exécution & contrôle qualité', 7),
  ('methode', 'step3Desc', 'Étape 3 — Description', 'textarea', 'Coordination des équipes sur le chantier, points d’avancement réguliers et respect des normes.', 8),
  ('methode', 'step4Title', 'Étape 4 — Titre', 'text', '4. Livraison & suivi après-vente', 9),
  ('methode', 'step4Desc', 'Étape 4 — Description', 'textarea', 'Réception des travaux avec vous, vérifications finales et accompagnement de maintenance.', 10),
  ('methode', 'step1Image', 'Étape 1 — Image', 'image', 'assets/images/1.jpg', 11),
  ('methode', 'step2Image', 'Étape 2 — Image', 'image', 'assets/images/2.jpg', 12),
  ('methode', 'step3Image', 'Étape 3 — Image', 'image', 'assets/images/exteri.jpg', 13),
  ('methode', 'step4Image', 'Étape 4 — Image', 'image', 'assets/images/finition.jpg', 14),

  -- ACTUALITÉS (actualites)
  ('actualites', 'heroTitle', 'Titre principal', 'text', 'Actualités, chantiers récents et retours de nos clients.', 1),
  ('actualites', 'newsHeading', 'Titre section Actualités', 'text', 'Dernières publications', 2),
  ('actualites', 'testHeading', 'Titre section Témoignages', 'text', 'Ce que disent nos clients', 3),

  -- CONTACT (contact)
  ('contact', 'heroTitle', 'Titre principal', 'text', 'Contact, devis & assistance client.', 1),
  ('contact', 'infoHeading', 'Titre panneau informations', 'text', 'Un interlocuteur dédié pour chaque demande.', 2),
  ('contact', 'infoText', 'Texte panneau informations', 'textarea', 'Décrivez votre besoin via le formulaire ci-contre. Notre équipe technique analyse votre demande et vous répond rapidement.', 3),
  ('contact', 'formHeading', 'Titre du formulaire', 'text', 'Envoyer une demande', 4);

DELETE FROM pages;
INSERT INTO pages (id, title, slug, status, updated_at) VALUES
  ('home', 'Accueil', 'index.html', 'Publiée', '30 nov. 2026'),
  ('about', 'À propos', 'about.html', 'Publiée', '30 nov. 2026'),
  ('services', 'Services', 'services.html', 'Publiée', '30 nov. 2026'),
  ('realisations', 'Réalisations', 'realisations.html', 'Publiée', '30 nov. 2026'),
  ('methode', 'Notre méthode', 'methode.html', 'Publiée', '30 nov. 2026'),
  ('actualites', 'Actualités', 'actualites.html', 'Publiée', '30 nov. 2026'),
  ('contact', 'Contact & Devis', 'contact.html', 'Publiée', '30 nov. 2026');

DELETE FROM services;
INSERT INTO services (id, title, icon, category, description, image, active, link_url, points) VALUES
  (
    'srv-1',
    'Construction de bâtiments',
    'fa-building',
    'Gros œuvre',
    'Nous concevons et bâtissons des immeubles résidentiels, bureaux et locaux commerciaux solides, durables et conformes aux normes techniques les plus exigeantes.',
    'assets/images/exteri.jpg',
    1,
    '',
    'Étude de faisabilité technique, implantation et préparation rigoureuse du terrain
Exécution maîtrisée du gros œuvre, maçonnerie, toiture et étanchéité
Suivi quotidien du chantier, contrôle qualité des matériaux et livraison dans les délais'
  ),
  (
    'srv-2',
    'Architecture & planification',
    'fa-drafting-compass',
    'Conception',
    'Chaque projet réussi commence par une conception intelligente : nous transformons vos idées en plans précis, fonctionnels, esthétiques et adaptés à votre budget.',
    'assets/images/1.jpg',
    1,
    '',
    'Conception architecturale, plans 2D/3D et optimisation intelligente des espaces
Devis quantitatif détaillé, chiffrage transparent et calendrier d’exécution réaliste
Coordination technique complète entre les lots avant et pendant les travaux'
  ),
  (
    'srv-3',
    'Génie civil',
    'fa-hard-hat',
    'Structures',
    'Fondations profondes, ouvrages en béton armé et infrastructures techniques : nos ingénieurs garantissent la stabilité, la sécurité et la longévité de vos ouvrages.',
    'assets/images/2.jpg',
    1,
    '',
    'Terrassements, études de portance et dimensionnement des fondations
Ouvrages en béton armé, dalles techniques, soutènements et voiries
Contrôle structurel strict, essais de conformité et sécurité chantier'
  ),
  (
    'srv-4',
    'Rénovation & finitions',
    'fa-paint-roller',
    'Finitions',
    'Modernisez, réhabilitez et valorisez vos bâtiments existants grâce à des finitions soignées, durables et pensées pour le confort au quotidien.',
    'assets/images/finition.jpg',
    1,
    '',
    'Réhabilitation complète intérieure et extérieure de maisons, bureaux et commerces
Pose de revêtements, faux plafonds, menuiserie, peinture et éclairage architectural
Amélioration de l’isolation thermique, acoustique et valorisation du patrimoine'
  ),
  (
    'srv-5',
    'Électricité',
    'fa-bolt',
    'Technique',
    'Des installations électriques fiables, sécurisées et dimensionnées pour répondre aux besoins des habitations modernes, commerces et sites industriels.',
    'assets/images/electricite.jpg',
    1,
    '',
    'Câblage complet, armoires de distribution et tableaux électriques aux normes
Systèmes de protection, mise à la terre, onduleurs et solutions de secours
Diagnostic de pannes, maintenance préventive et mise en conformité'
  ),
  (
    'srv-6',
    'Plomberie',
    'fa-faucet',
    'Technique',
    'Installation et entretien de réseaux hydrauliques, sanitaires et de drainage performants pour un confort durable sans fuites ni pannes.',
    'assets/images/plomberie.jpg',
    1,
    '',
    'Alimentation en eau potable, réseaux multicouches et équipements sanitaires complets
Systèmes de pompage, surpresseurs, évacuation et traitement des eaux
Dépannage rapide, étanchéité des circuits et maintenance régulière'
  ),
  (
    'srv-7',
    'Solutions & Services Informatiques',
    'fa-laptop-code',
    'Informatique',
    'Pôle numérique piloté par Josué Mus : nous concevons des sites web professionnels, applications de gestion, systèmes connectés, tableaux de bord et architectures sécurisées pour digitaliser votre activité.',
    'assets/images/info.jpeg',
    1,
    'https://josue-mus.netlify.app/',
    'Sites web institutionnels et plateformes sur mesure rapides, modernes et adaptées mobile
Applications métiers et tableaux de bord temps réel (gestion de clients, devis, stocks et chantiers)
Systèmes API, bases de données fiables, hébergement cloud / Docker et automatisation des processus
Sécurisation des accès, surveillance réseau, sauvegardes et accompagnement technique continu'
  );

DELETE FROM realisations;
INSERT INTO realisations (id, title, category, location, year, image, status, summary) VALUES
  ('real-1', 'Villa Contemporaine Golf', 'Bâtiments résidentiels', 'Lubumbashi', '2026', 'assets/images/6.jpg', 'Livré', 'Conception complète, gros œuvre, menuiserie vitrée et aménagement extérieur paysager.'),
  ('real-2', 'Complexe Tertiaire Horizon', 'Bâtiments commerciaux', 'Lubumbashi', '2026', 'assets/images/exteri.jpg', 'Livré', 'Immeuble de bureaux R+3 avec façade vitrée, réseaux électriques haute capacité et climatisation.'),
  ('real-3', 'Chantier Structure & Béton Armé', 'Génie civil', 'Haut-Katanga', '2025', 'assets/images/2.jpg', 'En cours', 'Travaux de fondations profondes, dalles techniques et supervision de sécurité.'),
  ('real-4', 'Rénovation Intérieure Premium', 'Rénovation', 'Lubumbashi', '2025', 'assets/images/finition.jpg', 'Livré', 'Réhabilitation complète des espaces intérieurs, revêtements, faux plafonds et éclairage architectural.'),
  ('real-5', 'Tableau Électrique Industriel', 'Électricité & Plomberie', 'Kolwezi', '2026', 'assets/images/electricite.jpg', 'Livré', 'Installation et mise aux normes des armoires de distribution et systèmes de protection.'),
  ('real-6', 'Réseau Hydraulique & Sanitaire', 'Électricité & Plomberie', 'Lubumbashi', '2025', 'assets/images/plomberie.jpg', 'Livré', 'Déploiement complet de plomberie multicouche, pompage et évacuation technique.');

DELETE FROM actualites;
INSERT INTO actualites (id, title, category, date, image, published, summary) VALUES
  ('news-1', 'Lancement de deux nouveaux chantiers résidentiels à Lubumbashi', 'Chantiers', '26 nov. 2026', 'assets/images/1.jpg', 1, 'DIRNEX démarre la construction de deux résidences modernes intégrant des matériaux durables et une haute efficacité énergétique.'),
  ('news-2', 'Renforcement de notre pôle Génie Civil & Suivi Qualité', 'Entreprise', '18 nov. 2026', 'assets/images/5.jpg', 1, 'De nouveaux ingénieurs et protocoles d''inspection rejoignent nos équipes pour garantir des délais maîtrisés sur chaque projet.'),
  ('news-3', 'Modernisation des installations électriques : les bonnes pratiques', 'Conseils techniques', '08 nov. 2026', 'assets/images/electricite.jpg', 1, 'Découvrez comment sécuriser vos tableaux électriques et réduire les pertes d''énergie dans les bâtiments commerciaux.');

DELETE FROM quotes;
DELETE FROM quote_replies;
-- Les demandes de devis et messages clients démarrent à 0 et sont créés en temps réel depuis le site.

DELETE FROM team;
INSERT INTO team (id, name, role, specialty, status) VALUES
  ('tm-1', 'Josué Musombo', 'Directeur Technique', 'Génie civil & Coordination', 'Actif'),
  ('tm-2', 'Cédric Ilunga', 'Architecte Principal', 'Conception & Plans 3D', 'Actif'),
  ('tm-3', 'Nadia Kabongo', 'Cheffe de Chantier', 'Finitions & Contrôle qualité', 'Actif'),
  ('tm-4', 'Emmanuel Kalala', 'Responsable Électricité', 'Réseaux & Sécurité', 'Actif');

DELETE FROM testimonials;
INSERT INTO testimonials (id, author, company, rating, published, quote) VALUES
  ('test-1', 'Jean-Paul Kazadi', 'Résidence Golf', 5, 1, 'Un chantier livré dans les délais avec un niveau de finition irréprochable.'),
  ('test-2', 'Mireille Tshibangu', 'Clinique Espoir', 5, 1, 'Équipe réactive pour notre mise aux normes électrique et plomberie.'),
  ('test-3', 'David Mukendi', 'Entrepôt Katanga', 4, 1, 'Suivi rigoureux des fondations et excellente communication hebdomadaire.');

DELETE FROM notifications;
-- Les notifications démarrent à 0 et sont générées en temps réel lors des nouvelles demandes.

DELETE FROM gallery;
INSERT INTO gallery (file, label) VALUES
  ('assets/images/6.jpg', 'Villa moderne illuminée (Bannière)'),
  ('assets/images/exteri.jpg', 'Façade bâtiment commercial'),
  ('assets/images/1.jpg', 'Équipe DIRNEX sur chantier'),
  ('assets/images/2.jpg', 'Structure génie civil'),
  ('assets/images/3.JPG', 'Travaux techniques & gros œuvre'),
  ('assets/images/4.jpg', 'Supervision chantier'),
  ('assets/images/5.jpg', 'Engagement et suivi qualité'),
  ('assets/images/7.jpg', 'Réalisation architecturale'),
  ('assets/images/finition.jpg', 'Rénovation et finitions'),
  ('assets/images/electricite.jpg', 'Installation électrique'),
  ('assets/images/plomberie.jpg', 'Réseaux de plomberie'),
  ('assets/images/info.jpeg', 'Solutions & Services Informatiques'),
  ('assets/images/dirnex.JPG', 'Logo officiel DIRNEX');

DELETE FROM site_visits;
DELETE FROM trash;
