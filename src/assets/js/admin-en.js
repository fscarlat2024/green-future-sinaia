// Panoul in engleza: buton RO | EN in antet. In engleza, textele romanesti sunt inlocuite din dictionar pe masura ce apar.
// Limba implicita: alegerea salvata, altfel limba telefonului (orice nu e romana -> engleza).
(function () {
  const KEY = "gf_lang";
  const get = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const langs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "ro"]).join(",").toLowerCase();
  const lang = get() || (/(^|,)ro\b/.test(langs) ? "ro" : "en");
  window.gfAdminLang = lang;

  // buton RO | EN langa Iesire
  document.addEventListener("DOMContentLoaded", () => {
    const exit = document.getElementById("adm-logout");
    if (!exit) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "pn-exit pn-lang"; b.textContent = lang === "en" ? "RO" : "EN";
    b.setAttribute("aria-label", lang === "en" ? "Română" : "English");
    b.addEventListener("click", () => { try { localStorage.setItem(KEY, lang === "en" ? "ro" : "en"); } catch {} location.reload(); });
    exit.before(b);
  });
  if (lang !== "en") return;
  document.documentElement.lang = "en";

  const D = {
    "Am primit plata": "Payment received", "Plătită": "Paid", "Neplătită": "Unpaid", "Confirmi că ai primit plata? Oaspetele primește un email că totul este în regulă.": "Confirm you received the payment? The guest gets an email that everything is in order.", "Plata de la oaspeți": "Payments from guests", "Oaspeții care rezervă pe site și nu plătesc online văd aceste date după ce confirmi rezervarea: pe pagina rezervării și în emailul de confirmare. Îți plătesc direct ție, prin transfer bancar sau Revolut, cu codul rezervării la detalii. Completează ce folosești; poți lăsa goale câmpurile de care nu ai nevoie.": "Guests who book on the site and do not pay online see these details after you confirm the booking, on the booking page and in the confirmation email. They pay you directly, by bank transfer or Revolut, with the booking code in the details. Fill in what you use; leave the rest empty.", "Titularul contului": "Account holder", "Banca": "Bank", "Linkul tău de plată din Revolut: în aplicație, la profil, apasă pe numele tău și copiază linkul revolut.me. Din el facem automat codul QR pentru oaspeți.": "Your Revolut payment link: in the app, open your profile, tap your name and copy the revolut.me link. We make the QR code for guests from it automatically.", "Codul QR Revolut (opțional)": "Revolut QR code (optional)", "Dacă preferi, încarcă o captură de ecran cu codul QR din Revolut. Îl vedem în locul celui făcut din link.": "If you prefer, upload a screenshot of your Revolut QR code. It is shown instead of the one made from the link.", "Alege poza": "Choose image", "Șterge codul QR": "Delete QR code", "Fără cod QR": "No QR code", "Mențiuni pentru oaspeți (opțional)": "Notes for guests (optional)", "Salvează datele de plată": "Save payment details", "Datele de plată au fost salvate.": "Payment details saved.", "Codul QR a fost salvat.": "QR code saved.", "Codul QR a fost șters.": "QR code deleted.", "Se încarcă codul QR...": "Uploading the QR code...", "IBAN-ul nu pare corect. Verifică cifrele.": "This IBAN does not look right. Check the digits.", "Linkul Revolut nu pare corect. Scrie de exemplu revolut.me/numele-tau.": "This Revolut link does not look right. Write for example revolut.me/your-name.", "Scrie titularul contului.": "Enter the account holder.", "Parola nouă trebuie să aibă cel puțin 8 caractere, cu cel puțin o literă mare, o literă mică și o cifră.": "The new password needs at least 8 characters, with at least one uppercase letter, one lowercase letter and one digit.",
    "Panou": "Panel", "Ieșire": "Log out", "Ieși din cont": "Log out", "Înapoi la aplicație": "Back to the app", "‹ Înapoi la aplicație": "‹ Back to the app", "Apartamente, bistro, spa": "Apartments, bistro, spa", "Te deconectezi de pe acest telefon": "Sign out on this phone", "Profilul meu": "My profile", "Nume, telefon, poză": "Name, phone, photo", "Numele afișat oaspeților": "Name shown to guests", "Telefon (WhatsApp)": "Phone (WhatsApp)", "Alege o poză": "Choose a photo", "Șterge poza": "Delete photo", "Salvează": "Save", "Meniu panou": "Panel menu", "Panou - Green Future Sinaia": "Panel - Green Future Sinaia",
    "Email sau parolă greșită.": "Wrong email or password.", "Codul nu este corect.": "This code is not correct.", "Codul a expirat. Cere altul.": "This code has expired. Ask for a new one.", "Nu am putut trimite emailul cu codul. Încearcă din nou peste câteva minute.": "We could not send the email with the code. Try again in a few minutes.", "Parola actuală nu e corectă.": "The current password is not correct.",
    "Parola nouă trebuie să aibă cel puțin 8 caractere.": "The new password must have at least 8 characters.",
    "Parola nouă trebuie să fie diferită de cea actuală.": "The new password must be different from the current one.",
    "Prea multe încercări. Reîncearcă în 15 minute.": "Too many attempts. Try again in 15 minutes.",
    "Perioada se suprapune cu o rezervare sau cu un calendar extern.": "The period overlaps a booking or an external calendar.",
    "Rezervarea și-a schimbat deja starea.": "The booking has already changed status.",
    "Completează ambele ore, diferite între ele, sau lasă-le goale pe amândouă.": "Fill in both times, different from each other, or leave both empty.",
    "Mută sau șterge întâi produsele din această categorie.": "Move or delete the products in this category first.",
    "Scrie numele.": "Write the name.", "Adaugă cel puțin 3 poze.": "Add at least 3 photos.",
    "Scrie descrierea apartamentului și salveaz-o.": "Write the apartment description and save it.",
    "Poți avea cel mult 20 de poze.": "You can have at most 20 photos.", "Fișierul nu e o poză validă.": "The file is not a valid photo.",
    "Poza e prea mare.": "The photo is too large.", "Numărul de telefon nu pare corect.": "The phone number does not look right.",
    "Verifică datele: sfârșitul trebuie să fie după început, iar oferta valabilă cel puțin azi.": "Check the dates: the end must be after the start, and the offer valid at least today.",
    "Verifică valorile introduse.": "Check the values you entered.", "Pune un preț pe noapte înainte de a activa rezervările.": "Set a nightly price before turning on bookings.",
    "Linkul calendarului trebuie să înceapă cu https://.": "The calendar link must start with https://.",
    "Nu ai acces la acest apartament.": "You do not have access to this apartment.", "Cheia pentru notificări nu e pusă pe server.": "The notification key is not set on the server.",
    "De confirmat": "To confirm", "Confirmată": "Confirmed", "Refuzată": "Declined", "Anulată": "Cancelled", "Expirată": "Expired",
    "Sesiunea a expirat.": "Your session has expired.", "Operațiunea nu a reușit.": "The operation failed.", "Autentificarea nu a reușit.": "Sign-in failed.",
    "Intră în panou": "Sign in to the panel", "Parolă": "Password", "Intră": "Sign in", "Email": "Email",
    "Sună femeia de serviciu": "Call the cleaner", "Sună tehnicianul": "Call the technician", "Sună spălătoria": "Call the laundry",
    "Număr nesetat": "Number not set", "Fără proprietar setat": "No owner set", "Apartamentele mele": "My apartments",
    "Acasă": "Home", "grad de ocupare": "occupancy", "venit din platformă": "income from the platform",
    "rezervare de confirmat": "booking to confirm", "rezervări de confirmat": "bookings to confirm", "mesaj necitit": "unread message", "mesaje necitite": "unread messages",
    "Chat cu chiriașii": "Chat with guests", "Următorii oaspeți": "Next guests", "Nicio rezervare directă viitoare.": "No upcoming direct bookings.",
    "Mai mult": "More", "Site-ul": "The website", "Înapoi la Green Future": "Back to Green Future", "Din panou": "From the panel",
    "Nu există recenzii încă.": "No reviews yet.", "Emailul pleacă a doua zi după plecare, pentru rezervările directe confirmate.": "The email goes out the day after check-out, for confirmed direct bookings.",
    "Ascunsă": "Hidden", "Afișează": "Show", "Ascunde": "Hide", "Numerele apar ca butoane de apel la toți proprietarii.": "The numbers appear as call buttons for all owners.",
    "Femeia de serviciu": "Cleaner", "Tehnician": "Technician", "Spălătorie": "Laundry", "Salvează": "Save",
    "Oaspete fără note de la gazde.": "Guest without ratings from hosts.", "Alege": "Choose", "Comunicare": "Communication",
    "Notă privată, o vezi doar tu": "Private note, only you see it", "Curățenie lăsată": "Cleanliness", "Respectarea regulilor": "Following the rules",
    "L-aș primi din nou": "I would host them again", "Notă (opțional, privată)": "Note (optional, private)",
    "Celelalte gazde văd doar mediile, nu și nota scrisă.": "Other hosts see only the averages, not the written note.",
    "Actualizează nota": "Update rating", "Salvează nota": "Save rating", "Notează oaspetele": "Rate the guest",
    "Rezervări": "Bookings", "Nimic de confirmat.": "Nothing to confirm.", "Confirmă": "Confirm", "Refuză": "Decline",
    "Refuzi această rezervare? Oaspetele primește un email.": "Decline this booking? The guest gets an email.", "Anulează": "Cancel",
    "Anulezi această rezervare confirmată? Oaspetele primește un email.": "Cancel this confirmed booking? The guest gets an email.",
    "Nu există rezervări încă.": "No bookings yet.", "Se trimite...": "Sending...", "Anunț în aplicație": "In-app announcement",
    "Titlu": "Title", "Mesaj": "Message", "Pagina deschisă la apăsare": "Page opened on tap", "Prima pagină": "Home page", "Trimite": "Send",
    "Nouă": "New", "Livrată": "Delivered", "Comenzi la cameră": "Room orders", "Nicio comandă nouă.": "No new orders.",
    "Lista se actualizează singură. Lasă pagina deschisă și atinge ecranul o dată ca să se audă sunetul la comenzile noi.": "The list updates by itself. Keep the page open and tap the screen once so new orders make a sound.",
    "Marchează livrată": "Mark delivered", "Nu există comenzi încă.": "No orders yet.", "Program comenzi": "Ordering hours",
    "Acum se primesc comenzi.": "Orders are open now.", "Acum nu se primesc comenzi.": "Orders are closed now.", "Fără program: comenzile se primesc oricând.": "No schedule: orders are accepted any time.",
    "De la": "From", "Până la": "Until", "Salvează programul": "Save hours", "Ștergi produsul din meniu? Comenzile vechi rămân.": "Delete the product from the menu? Past orders stay.",
    "Șterge produsul": "Delete product", "Poză": "Photo", "Fără poză.": "No photo.", "Alege o poză": "Choose a photo", "Se încarcă...": "Uploading...",
    "Poza nu a putut fi încărcată.": "The photo could not be uploaded.", "Scoate poza": "Remove photo", "‹ Înapoi la meniu": "‹ Back to menu",
    "Produs nou": "New product", "Nume în română": "Name in Romanian", "Nume în engleză (opțional)": "Name in English (optional)", "Preț (lei)": "Price (lei)",
    "Descriere în română": "Description in Romanian", "Descriere în engleză": "Description in English", "Alergeni în română": "Allergens in Romanian", "Alergeni în engleză": "Allergens in English",
    "Verifică alergenii cu bucătăria. Ce scrii aici văd oaspeții înainte să comande.": "Check the allergens with the kitchen. Guests see this before ordering.",
    "Apare în meniu": "Shown in the menu", "Adaugă produsul": "Add product", "Nu apare în meniu": "Not shown in the menu", "Epuizat azi: reactivează": "Sold out today: reactivate",
    "Epuizat azi": "Sold out today", "Editează": "Edit", "Nume în engleză": "Name in English", "Salvează categoria": "Save category", "Adaugă produs": "Add product",
    "Redenumește": "Rename", "Ștergi categoria goală?": "Delete the empty category?", "Șterge categoria": "Delete category", "Categorie nouă": "New category",
    "Adaugă categoria": "Add category", "Categorie": "Category", "Meniu": "Menu", "Meniu bistro": "Bistro menu", "Comenzi": "Orders",
    "Ai mesaje necitite.": "You have unread messages.", "Nimic necitit.": "Nothing unread.", "Nu există mesaje încă.": "No messages yet.",
    "Scrie răspunsul": "Write your reply", "Răspuns": "Reply", "Înapoi": "Back", "Mesaje": "Messages",
    "Oaspeți": "Guests", "Nu există conturi încă.": "No accounts yet.", "Nivel": "Level", "Membri": "Members", "Doar informare": "Information only",
    "Toți oaspeții": "All guests", "Oaspete șters": "Deleted guest", "Niciun telefon cu aplicația nu e autentificat în acest public.": "No phone with the app is signed in for this audience.",
    "Ofertă nouă": "New offer", "Oferte": "Offers",
    "Scrie {nume} ca să apară prenumele oaspetelui în cont. Oferta se folosește o singură dată, iar reducerea nu se adună cu cea de nivel. La sejur se aplică doar apartamentelor care participă la club.": "Write {nume} to show the guest's first name in their account. The offer can be used once, and the discount does not add up with the level discount. For stays it only applies to apartments in the club.",
    "Pentru cine": "For whom", "Reducere la sejur": "Discount on stays", "Reducere la bistro": "Discount at the bistro", "Reducere (%)": "Discount (%)",
    "Valabilă până la": "Valid until", "Creează oferta": "Create offer", "Oaspeții le văd în tabul Cont.": "Guests see them in the Account tab.",
    "Activă": "Active", "Oprită": "Stopped", "Trimiți notificarea? Nu poate fi retrasă.": "Send the notification? It cannot be undone.",
    "Trimite notificare": "Send notification", "Oprești oferta?": "Stop the offer?", "Oprește": "Stop", "Nu există oferte încă.": "No offers yet.",
    "Numele apartamentului": "Apartment name", "Câte persoane": "How many guests", "Tip (ex. garsonieră, 2 camere)": "Type (e.g. studio, 2 rooms)",
    "O frază scurtă": "A short tagline", "De ce ai amenajat locul așa? Ce simte cineva când intră aici?": "Why did you design the place this way? How does it feel to walk in?",
    "Povestea apartamentului (apare într-un chenar auriu)": "The apartment's story (shown in a gold frame)", "Descriere": "Description",
    "Facilități, câte una pe rând": "Amenities, one per line", "Mesaj către oaspeții tăi": "Message your guests", "Trimite un mesaj pe telefon oaspeților care au stat sau vor sta la apartamentul tău.": "Send a phone message to guests who have stayed or will stay at your apartment.", "Apartamentul": "Apartment", "Trimise": "Sent", "Facilități (adaugă câte vrei; piscina, spa-ul și sala apar automat)": "Amenities (add as many as you like; the pool, spa and gym are added automatically)", "Nicio facilitate încă.": "No amenities yet.", "Ex.: Balcon cu vedere la munte": "E.g. Balcony with mountain view", "Facilitate nouă": "New amenity", "Adaugă": "Add", "Facilități": "Amenities", "Salvează facilitățile": "Save amenities", "Facilitățile au fost salvate. Apar pe pagina apartamentului.": "Amenities saved. They show on the apartment page.", "Nota pe Booking (ex. 9,4)": "Booking score (e.g. 9.4)",
    "Număr evaluări pe Booking": "Number of Booking reviews", "Link Booking": "Booking link", "Apartament nou": "New apartment",
    "Îl poți completa pe rând. Apare pe site abia după ce îl trimiți și e aprobat.": "You can fill it in step by step. It appears on the site only after you submit it and it is approved.",
    "Continuă cu pozele": "Continue with photos", "Alege poze": "Choose photos",
    "Poza nu a putut fi încărcată. Verifică internetul și încearcă din nou.": "The photo could not be uploaded. Check your connection and try again.",
    "Ștergi poza?": "Delete the photo?", "Șterge": "Delete", "Prima": "First", "Prezentare": "Presentation", "Salvează prezentarea": "Save presentation", "Publicare": "Publishing",
    "Ai nevoie de cel puțin 3 poze, descriere și preț pe noapte. Pentru rezervări, bifează și „Rezervările sunt active pe site”.": "You need at least 3 photos, a description and a nightly price. For bookings, also tick \"Bookings are active on the site\".",
    "Publică": "Publish", "Trimis, așteaptă aprobarea": "Submitted, awaiting approval", "Trimite spre aprobare": "Submit for approval", "Aprobă": "Approve",
    "Scoate de pe site": "Remove from site", "Prima poză apare în listă.": "The first photo is shown in the list.", "Setări": "Settings",
    "Rezervările sunt active pe site": "Bookings are active on the site", "Confirmare pe loc, fără aprobarea proprietarului": "Instant confirmation, without the owner's approval",
    "Particip la Green Future Club: oaspeții Silver primesc 5%, iar cei Gold 10% din prețul nopților, din încasarea proprietarului": "I take part in Green Future Club: Silver guests get 5% and Gold guests 10% off the nightly price, from the owner's income",
    "Preț pe noapte (lei)": "Price per night (lei)", "Curățenie (lei)": "Cleaning (lei)", "Oaspeți maxim": "Max guests", "Nopți minim": "Minimum nights",
    "Anulare gratuită (zile înainte)": "Free cancellation (days before)", "Ora de sosire": "Check-in time", "Ora de plecare": "Check-out time",
    "Email proprietar (primește rezervările)": "Owner email (receives bookings)", "Telefon proprietar (îl vede oaspetele confirmat)": "Owner phone (shown to confirmed guests)",
    "Calendar Booking.com / Airbnb (link iCal)": "Booking.com / Airbnb calendar (iCal link)",
    "Pune pe pauză preluarea din Booking / Airbnb. Atenție: rezervările noi de acolo nu mai închid perioada aici.": "Pause importing from Booking / Airbnb. Note: new bookings there will no longer block dates here.",
    "Calendare externe": "External calendars", "Editare apartament": "Edit apartment", "Zile libere, prețuri pe perioade, rezervări": "Free days, seasonal prices, bookings", "Descriere": "Description", "O frază scurtă (sub numele apartamentului)": "A short sentence (under the apartment name)", "Descrierea (un rând gol între paragrafe)": "Description (a blank line between paragraphs)", "Salvează descrierea": "Save description", "Descrierea a fost salvată. Apare pe pagina apartamentului; în engleză se traduce singură în câteva minute.": "The description was saved. It appears on the apartment page; the English version is translated automatically within a few minutes.", "Adaugă, șterge, alege prima poză": "Add, delete, choose the first photo", "Nume, descriere și facilități": "Name, description and amenities", "Ce citește oaspetele despre apartament": "What guests read about the apartment", "Ce are apartamentul": "What the apartment has", "Prețuri, persoane și copii": "Prices, guests and children", "Preț pe noapte, câte persoane, mese și taxe": "Nightly price, number of guests, meals and fees", "Regulamentul casei": "House rules", "Check-in online și regulament": "Online check-in and house rules", "Wi-Fi, chei, parcare, după check-in": "Wi-Fi, keys, parking, after check-in", "Publicare": "Publishing", "Vezi pagina pe site": "View the page on the site", "Setările apartamentului": "Apartment settings", "Poze, descriere, prețuri și persoane, regulament": "Photos, description, prices and guests, house rules", "Poze, facilități, prețuri și persoane, regulament": "Photos, amenities, prices and guests, house rules", "Calendar, prețuri pe perioade, rezervările apartamentului": "Calendar, seasonal prices, this apartment's bookings", "Pozele apar pe pagina apartamentului, în ordinea de aici. Prima e poza mare.": "Photos appear on the apartment page in this order. The first one is the large photo.", "Calendar și rezervări": "Calendar and bookings", "Poze, descriere, facilități, regulament, informații pentru oaspeți": "Photos, description, amenities, house rules, guest information", "Poze, facilități, regulament, informații pentru oaspeți": "Photos, amenities, house rules, guest information", "Calendar, prețuri, reguli de rezervare, rezervările apartamentului": "Calendar, prices, booking rules, this apartment's bookings", "Prețuri și reguli de rezervare": "Prices and booking rules", "Rezervările apartamentului": "This apartment's bookings", "Nicio rezervare viitoare.": "No upcoming bookings.", "Toate rezervările ›": "All bookings ›", "Pune acest link în Booking.com sau Airbnb, ca rezervările de aici să închidă perioada și acolo:": "Put this link in Booking.com or Airbnb so bookings made here block the dates there too:",
    "Link calendar exportat": "Exported calendar link", "Preluarea din Booking / Airbnb e pe pauză. Perioadele deja preluate rămân închise.": "Importing from Booking / Airbnb is paused. Dates already imported stay blocked.",
    "Nu s-a sincronizat încă.": "Not synced yet.", "Sincronizează acum": "Sync now", "Până la (exclusiv)": "Until (exclusive)",
    "Prețuri pe perioade": "Seasonal prices", "Sezon, sărbători, weekenduri. În afara acestor perioade se aplică prețul de bază.": "Season, holidays, weekends. Outside these periods the base price applies.",
    "Etichetă": "Label", "Adaugă perioada": "Add period", "Perioade închise": "Blocked dates", "Motiv": "Reason", "Închide perioada": "Block dates",
    "Adaugă apartament": "Add apartment", "Apartament": "Apartment", "Apartamente": "Apartments",
    "Ex.: Fumatul interzis în apartament. Liniște după ora 22. Animalele de companie doar cu acordul gazdei.": "E.g.: No smoking in the apartment. Quiet after 10 pm. Pets only with the host's consent.",
    "Check-in online": "Online check-in", "Check-in": "Check-in",
    "Oaspetele trimite poza buletinului și bifează regulamentul. Rezervările de pe site primesc linkul automat. Pentru oaspeții de pe Booking sau Airbnb, trimite-le acest link pe WhatsApp:": "The guest sends a photo of their ID and ticks the rules. Bookings made on the site get the link automatically. For guests from Booking or Airbnb, send them this link on WhatsApp:",
    "Link check-in": "Check-in link", "Copiază linkul": "Copy link", "Copiat": "Copied", "Regulamentul apartamentului a fost salvat.": "The apartment rules were saved.",
    "Regulamentul apartamentului (opțional; dacă îl scrii, oaspetele trebuie să-l bifeze)": "Apartment rules (optional; if you write them, the guest must accept them)",
    "Salvează regulamentul": "Save rules", "Ciornă, nu apare pe site": "Draft, not on the site", "Așteaptă aprobarea": "Awaiting approval", "Publicat": "Published",
    "Descarcă poza": "Download photo", "✓ regulament condominiu": "✓ condominium rules", "✓ regulament apartament": "✓ apartment rules",
    "Nu exista niciun regulament de bifat la momentul trimiterii.": "There were no rules to accept when this was sent.",
    "Vezi buletinul": "View ID", "Vezi buletinul (nou)": "View ID (new)",
    "Scrie aici regulamentul simplificat al condominiului. Cât e gol, oaspeții nu au ce bifa.": "Write the simplified condominium rules here. While empty, guests have nothing to accept.",
    "Regulamentul condominiului a fost salvat. Apare la toate check-in-urile noi.": "The condominium rules were saved. They appear on all new check-ins.",
    "Regulamentul condominiului": "Condominium rules", "Text": "Text",
    "Îl văd toți oaspeții la check-in și trebuie să-l bifeze. Regulamentul fiecărui apartament îl scrie proprietarul, la Apartamente.": "All guests see it at check-in and must accept it. Each apartment's rules are written by its owner, under Apartments.",
    "Buletinele trimise de oaspeți. Le vezi doar tu, pentru apartamentele tale, și se șterg automat la 30 de zile după plecare.": "IDs sent by guests. Only you see them, for your apartments, and they are deleted automatically 30 days after check-out.",
    "Niciun check-in încă.": "No check-ins yet.", "Parola mea": "My password", "Parola nouă nu e la fel în cele două câmpuri.": "The new password is not the same in both fields.",
    "Parola a fost schimbată. Pe celelalte telefoane și calculatoare trebuie să intri din nou cu parola nouă.": "Your password was changed. On other phones and computers you need to sign in again with the new password.",
    "Parola actuală": "Current password", "Parola nouă": "New password", "Repetă parola nouă": "Repeat the new password", "Schimbă parola": "Change password",
    "Parola nouă trebuie să aibă cel puțin 8 caractere": "The new password must have at least 8 characters",
    "Prețuri, calendar, reguli": "Prices, calendar, rules", "Recenzii": "Reviews", "Ce spun oaspeții": "What guests say", "Buletine și regulament": "IDs and rules",
    "Bistro, la cameră": "Bistro, room service", "Produse, prețuri, program": "Products, prices, hours", "Conturi și nivele": "Accounts and levels",
    "Reduceri personalizate": "Personal discounts", "Notificări": "Notifications", "Anunț în aplicație ": "In-app announcement", "Echipa": "Team", "Numere de telefon": "Phone numbers",
    "Schimbă parola ": "Change password",
    "Wi-Fi\nBucătărie utilată\nBalcon": "Wi-Fi\nEquipped kitchen\nBalcony",
    "Cui trimiți": "Send to",
    "Programări spa": "Spa bookings", "Intervale și programări": "Time slots and bookings", "Prețuri piscină, spa, sală": "Pool, spa, gym prices",
    "Program și locuri": "Hours and places", "Programările online sunt pornite": "Online booking is on", "Deschide la": "Opens at", "Închide la": "Closes at",
    "Durata unui interval": "Length of a time slot", "Locuri într-un interval": "Places in a time slot", "Cel mult persoane la o programare": "Max people per booking",
    "Cu câte zile înainte se poate programa": "How many days ahead people can book", "Mesaj pe site (opțional), ex. Prosoapele se primesc la recepție": "Message on the site (optional), e.g. Towels are handed out at reception",
    "Mesaj în engleză": "Message in English", "Salvează programul": "Save the schedule", "Salvat. Intervalele noi apar imediat pe site, la Piscină & Spa.": "Saved. The new time slots show on the site right away, under Pool & Spa.",
    "Nicio programare de azi înainte.": "No bookings from today on.", "Anulată": "Cancelled", "Anulează": "Cancel",
    "30 minute": "30 minutes", "45 minute": "45 minutes", "1 oră": "1 hour", "1,5 ore": "1.5 hours", "2 ore": "2 hours", "2,5 ore": "2.5 hours", "3 ore": "3 hours", "4 ore": "4 hours",
    "Abonamente": "Passes", "Piscină, spa, sală": "Pool, spa, gym", "Piscină și spa": "Pool and spa", "Sală de fitness": "Fitness room",
    "Prețurile de la piscină, spa și sală. După salvare apar imediat pe pagina Abonamente.": "Prices for the pool, spa and gym. After saving they appear right away on the Passes page.",
    "Anunț (ex. Spa-ul este închis temporar). Gol = fără anunț": "Notice (e.g. The spa is temporarily closed). Empty = no notice",
    "Anunț în engleză": "Notice in English", "Descriere în engleză": "Description in English", "Nume": "Name",
    "Perioadă (ex. luni – joi)": "Period (e.g. Monday – Thursday)", "Perioadă în engleză": "Period in English",
    "Preț adulți (lei)": "Adult price (lei)", "Preț copii (lei)": "Children price (lei)", "Preț elevi (lei)": "Student price (lei)",
    "Evidențiat": "Highlighted", "Ștergi abonamentul?": "Delete this pass?", "Adaugă abonament": "Add pass",
    "Masaj și închirieri": "Massage and rentals", "Adaugă": "Add", "Salvează prețurile": "Save prices",
    "Apartamentele mele": "My apartments", "‹ Înapoi": "‹ Back", "Calendar și prețuri": "Calendar and prices", "Luna trecută": "Previous month", "Luna următoare": "Next month",
    "preț special": "special price", "închis": "closed", "ocupat în Booking/Airbnb": "taken on Booking/Airbnb", "rezervat": "booked", "extern": "external",
    "Setează prețul": "Set the price", "Preț standard": "Standard price", "Închide datele": "Close dates", "Deschide datele": "Open dates", "Scrie prețul pe noapte.": "Enter the nightly price.",
    "lei / noapte": "lei / night", "nopți minim": "min nights", "Etichetă (ex. Revelion)": "Label (e.g. New Year)", "Preț pe noapte": "Nightly price", "Nopți minim": "Minimum nights",
    "Nicio perioadă cu preț special.": "No special-price periods.", "Nicio perioadă închisă.": "No closed periods.",
    "Perioadele puse din calendar. În afara lor se aplică prețul de bază sau cel de weekend.": "Periods set from the calendar. Outside them the base or weekend price applies.",
    "rezervări pornite": "bookings on", "rezervări oprite": "bookings off", "Nu ai încă niciun apartament.": "You have no apartments yet.",
    " · apasă și ultima zi, dacă vrei mai multe": " · tap the last day too, for more nights",
    "O singură dată": "Once", "Săptămânal": "Weekly", "Lunar": "Monthly", "Anual": "Yearly", "Data": "Date", "Ora": "Time", "Repetare": "Repeat",
    "Când trimiți": "When to send", "Acum": "Now", "La o dată și oră": "At a date and time", "Trimite acum": "Send now", "Programează": "Schedule", "Programate": "Scheduled",
    "Se programează...": "Scheduling...", "Notificarea a fost programată.": "The notification was scheduled.", "Alege data și ora.": "Choose the date and time.",
    "Anulezi notificarea programată?": "Cancel the scheduled notification?",
    "Ora României. Notificarea pleacă în câteva minute după ora aleasă. La repetare, se trimite din nou în aceeași zi a săptămânii, lunii sau anului.": "Romanian time. The notification goes out a few minutes after the chosen time. When repeated, it is sent again on the same day of the week, month or year.",
    "Poți trimite o notificare pe săptămână. O poți trimite acum sau o poți programa la o dată și oră, o singură dată sau repetat. Folosește-o pentru lucruri utile: o perioadă liberă, o reducere, o veste despre apartament.": "You can send one notification a week. Send it now or schedule it for a date and time, once or repeated. Use it for useful things: a free period, a discount, news about the apartment.",
    "Momentan niciun oaspete al apartamentului tău nu are aplicația cu notificări. Poți programa notificarea; ajunge la oaspeții care au aplicația în momentul trimiterii.": "Right now no guest of your apartment has the app with notifications. You can schedule the notification; it reaches the guests who have the app when it is sent.",
    "Alege o dată și o oră din viitor, în următorul an.": "Choose a future date and time, within the next year.", "Poți avea cel mult 5 notificări programate. Anulează una ca să adaugi alta.": "You can have at most 5 scheduled notifications. Cancel one to add another.",
    "Alege apartamentul ca să-i vezi recenziile.": "Choose an apartment to see its reviews.", "Nicio recenzie încă": "No reviews yet",
    "Administrativ": "Admin", "Femeia de serviciu, tehnician, spălătorie": "Cleaner, technician, laundry", "Ex.: 0722 123 456": "E.g.: 0722 123 456",
    "Numerele tale pentru femeia de serviciu, tehnician și spălătorie. Apar ca butoane de apel pe pagina Acasă. Dacă lași un câmp gol, apare numărul complexului, dacă există.": "Your numbers for the cleaner, technician and laundry. They appear as call buttons on the Home page. If you leave a field empty, the complex's number is shown, if there is one.",
    "Numerele complexului. Apar ca butoane de apel pe pagina Acasă la proprietarii care nu și-au pus numerele lor.": "The complex's numbers. They appear as call buttons on the Home page for owners who have not set their own.",
    " · vezi pagina ›": " · view page ›", " · calendar și prețuri ›": " · calendar and prices ›", "Vezi pagina, cum o vede oaspetele ›": "See the page as guests see it ›", "Editează numerele de telefon ›": "Edit phone numbers ›", "Număr nesetat · adaugă-l": "Number not set · add it",
    "Persoane și copii": "Guests and children", "Prețul de bază e pentru (persoane)": "Base price is for (guests)", "Fiecare persoană în plus": "Each extra guest",
    "lei / noapte": "lei / night", "% din preț": "% of the price", "Copii gratuit": "Children free", "Copiii mai mari plătesc (lei / noapte)": "Older children pay (lei / night)", "ca un adult": "same as an adult",
    "toți copiii (până la 14 ani)": "all children (up to 14)",
    "Prețul pe noapte e pentru numărul de persoane de mai jos. Pentru fiecare persoană în plus adaugi o sumă sau un procent din prețul nopții. Lasă gol dacă prețul e același oricâte persoane vin.": "The nightly price is for the number of guests below. For each extra guest you add an amount or a percentage of the nightly price. Leave it empty if the price is the same however many guests come.",
    "Copiii sub vârsta aleasă stau gratuit. Cei mai mari plătesc prețul de copil doar dacă depășesc persoanele incluse; gol = la fel ca un adult.": "Children under the chosen age stay free. Older children pay the child price only beyond the included guests; empty = same as an adult.",
    "Taxe suplimentare (la alegerea oaspetelui)": "Extra fees (chosen by the guest)", "+ Adaugă o taxă": "+ Add a fee", "pe sejur": "per stay", "pe noapte": "per night", "Ex.: Animal de companie": "E.g.: Pet",
    "Oaspetele le bifează la rezervare dacă are nevoie, de exemplu animal de companie, pat suplimentar sau parcare. Se adaugă la total.": "The guest ticks them when booking if needed, for example a pet, an extra bed or parking. They are added to the total.",
    "Calendar": "Calendar", "Apasă pe o zi ca să vezi cine stă atunci.": "Tap a day to see who is staying then.", "confirmată": "confirmed", "de confirmat": "to confirm",
    "Booking/Airbnb": "Booking/Airbnb", "Vezi rezervarea în listă": "See the booking in the list", "De confirmat": "To confirm", "Confirmată": "Confirmed", "liber": "free",
    "Programări spa și fitness": "Spa and fitness bookings", "Acceptă": "Accept", "Refuză": "Decline", "plata: cash la recepție": "payment: cash at the reception", "plata: încă nealeasă": "payment: not chosen yet",
    "Salvat. Prețurile apar acum pe site și în aplicație, la Abonamente.": "Saved. The prices now appear on the site and in the app, under Passes.",
  };
  // texte cu numere sau nume in ele
  const P = [
    [/^(\d+) de confirmat\. Cererile fără răspuns expiră după 24 de ore\.$/, (m) => `${m[1]} to confirm. Requests without an answer expire after 24 hours.`],
    [/^(.*) ocupare · (\d+) din (\d+) nopți · luna trecută (.*)$/, (m) => `${m[1]} occupancy · ${m[2]} of ${m[3]} nights · last month ${m[4]}`],
    [/^Ocupare (.*)$/, (m) => `Occupancy ${m[1]}`],
    [/^Luna trecută: (.*) din platformă\. Venitul include doar rezervările directe, pentru că Booking și Airbnb nu transmit prețuri în calendar\. Ocuparea le include și pe ale lor\.$/, (m) => `Last month: ${m[1]} from the platform. Income includes only direct bookings, because Booking and Airbnb do not share prices in the calendar. Occupancy includes theirs too.`],
    [/^(.*) · (\d+) oaspeți · (.*) lei(?: \(reducere club (.*) lei\))?$/, (m) => `${m[1]} · ${m[2]} guests · ${m[3]} lei${m[4] ? ` (club discount ${m[4]} lei)` : ""}`],
    [/^Media (.*) din (\d+) recenzii vizibile\.$/, (m) => `Average ${m[1]} from ${m[2]} visible reviews.`],
    [/^(⚠|★) Notat de (\d+) gazd[ăe]: comunicare (.*) · curățenie (.*) · reguli (.*) · l-ar primi din nou: (\d+) din (\d+)$/, (m) => `${m[1]} Rated by ${m[2]} host${m[2] === "1" ? "" : "s"}: communication ${m[3]} · cleanliness ${m[4]} · rules ${m[5]} · would host again: ${m[6]} of ${m[7]}`],
    [/^Nota ta: comunicare (.*) · curățenie (.*) · reguli (\d)( · nu l-ai primi din nou)?$/, (m) => `Your rating: communication ${m[1]} · cleanliness ${m[2]} · rules ${m[3]}${m[4] ? " · you would not host again" : ""}`],
    [/^(\d) foarte bine$/, (m) => `${m[1]} very good`], [/^(\d) foarte rău$/, (m) => `${m[1]} very bad`],
    [/^Trimiți anunțul pe (\d+) telefoane\? Nu poate fi retras\.$/, (m) => `Send the announcement to ${m[1]} phones? It cannot be undone.`],
    [/^(\d+) telefoane cu aplicația\.$/, (m) => `${m[1]} phones with the app.`],
    [/^(\d+) telefoane cu aplicația, din care (\d+) clienți Attitude\.$/, (m) => `${m[1]} phones with the app, ${m[2]} of them Attitude customers.`],
    [/^Toți utilizatorii Green Future \((\d+)\)$/, (m) => `All Green Future users (${m[1]})`],
    [/^Clienții Attitude: au comandat la bistro din aplicație \((\d+)\)$/, (m) => `Attitude customers: ordered at the bistro in the app (${m[1]})`],
    [/^Trimis: (\d+)(?:, nereușite: (\d+))?\.$/, (m) => `Sent: ${m[1]}${m[2] ? `, failed: ${m[2]}` : ""}.`],
    [/^Notificări trimise: (\d+)(?:, nereușite: (\d+))?\.?$/, (m) => `Notifications sent: ${m[1]}${m[2] ? `, failed: ${m[2]}` : ""}.`],
    [/^(\d+) comenzi noi\.$/, (m) => `${m[1]} new orders.`],
    [/^(\d+) programări de azi înainte\.$/, (m) => `${m[1]} bookings from today on.`],
    [/^(.*) · (\d+) persoane$/, (m) => `${m[1]} · ${m[2]} people`],
    [/^(\d\d:\d\d) · (.*) · (\d+) (persoană|persoane)$/, (m) => `${m[1]} · ${m[2]} · ${m[3]} ${m[3] === "1" ? "person" : "people"}`],
    [/^Intervalele de acum: (.*)\.$/, (m) => `Current time slots: ${m[1].replace("niciunul (programul e prea scurt pentru durata aleasă)", "none (the hours are too short for the chosen length)")}.`], [/^(\d+) produse$/, (m) => `${m[1]} products`],
    [/^(\d+) produse\. Modificările apar imediat pe site și în aplicație\.$/, (m) => `${m[1]} products. Changes appear right away on the site and in the app.`],
    [/^(\d+) noi$/, (m) => `${m[1]} new`], [/^(\d+) conturi în Green Future Club\.$/, (m) => `${m[1]} accounts in Green Future Club.`],
    [/^(\d+) sejururi încheiate · (\d+) comenzi livrate$/, (m) => `${m[1]} completed stays · ${m[2]} delivered orders`],
    [/^Se încarcă (\d+) din (\d+)\.\.\.$/, (m) => `Uploading ${m[1]} of ${m[2]}...`],
    [/^Poze \((\d+)\/20\)$/, (m) => `Photos (${m[1]}/20)`],
    [/^Nu pot citi (poza|pozele) (.*)\. Încearcă poze JPG sau PNG\.$/, (m) => `Cannot read ${m[1] === "poza" ? "the photo" : "the photos"} ${m[2]}. Try JPG or PNG photos.`],
    [/^Ultima sincronizare a eșuat: (.*)$/, (m) => `Last sync failed: ${m[1]}`],
    [/^Sincronizat: (.*)\. Se actualizează la 30 de minute\.$/, (m) => `Synced: ${m[1]}. Updates every 30 minutes.`],
    [/^(.*): (\d+) lei(, minim (\d+) nopți)?( \((.*)\))?$/, (m) => `${m[1]}: ${m[2]} lei${m[4] ? `, minimum ${m[4]} nights` : ""}${m[6] ? ` (${m[6]})` : ""}`],
    [/^(.*) · din calendarul extern(.*)$/, (m) => `${m[1]} · from the external calendar${m[2]}`],
    [/^(.*) · rezervare (GF-\w+)(.*)$/, (m) => `${m[1]} · booking ${m[2]}${m[3]}`],
    [/^(.*) · Booking \/ Airbnb \/ altă sursă(.*)$/, (m) => `${m[1]} · Booking / Airbnb / other source${m[2]}`],
    [/^Trimis (.*)\. Poza se șterge automat pe (.*)\.$/, (m) => `Sent ${m[1]}. The photo is deleted automatically on ${m[2]}.`],
    [/^Ștergi check-in-ul lui (.*), cu tot cu poza buletinului\?$/, (m) => `Delete ${m[1]}'s check-in, together with the ID photo?`],
    [/^Act de identitate (.*)$/, (m) => `ID of ${m[1]}`],
    [/^(.*) · (.*) · până la (.*) · folosită de (\d+) ori$/, (m) => `${m[1]} · ${m[2]} · until ${m[3]} · used ${m[4]} times`],
    [/^Ap\. (.*)$/, (m) => `Apt. ${m[1]}`],
    [/^Curățenie (\d+) · confort (\d+) · facilități (\d+) · locație (\d+) · gazda (\d+) · calitate-preț (\d+)$/, (m) => `Cleanliness ${m[1]} · comfort ${m[2]} · facilities ${m[3]} · location ${m[4]} · host ${m[5]} · value ${m[6]}`],
    [/^(.*) pe nota camerei · (.*)$/, (m) => `${m[1]} on the room bill · ${m[2]}`],
    [/^Mută mai (sus|jos) (.*)$/, (m) => `Move ${m[1] === "sus" ? "up" : "down"} ${m[2]}`],
    [/^Apasă o zi, apoi ultima zi a perioadei\. Pui prețul sau închizi datele\. Prețul de bază nu e setat încă(?:, weekend (.*) lei)?\.$/, (m) => `Tap a day, then the last day of the period. Set a price or close the dates. Base price not set yet${m[1] ? `, weekend ${m[1]} lei` : ""}.`],
    [/^Apasă o zi, apoi ultima zi a perioadei\. Pui prețul sau închizi datele\. Preț de bază (.*) lei(?:, weekend (.*) lei)?\.$/, (m) => `Tap a day, then the last day of the period. Set a price or close the dates. Base price ${m[1]} lei${m[2] ? `, weekend ${m[2]} lei` : ""}.`],
    [/^Rezervat: (.*) \((GF-\w+)\), (.*) – (.*)\.$/, (m) => `Booked: ${m[1]} (${m[2]}), ${m[3]} – ${m[4]}.`],
    [/^(\d+) nopți$/, (m) => `${m[1]} nights`], [/^1 noapte$/, () => "1 night"],
    [/^ · (\d+) nopți$/, (m) => ` · ${m[1]} nights`], [/^ · 1 noapte$/, () => " · 1 night"],
    [/^Următoarea notificare imediată o poți trimite după (.*)\. O poți programa oricând\.$/, (m) => `You can send the next immediate notification after ${m[1]}. You can schedule one any time.`],
    [/^(.*) · (O singură dată|Săptămânal|Lunar|Anual) · următoarea: (.*)$/, (m) => `${m[1]} · ${({ "O singură dată": "Once", "Săptămânal": "Weekly", "Lunar": "Monthly", "Anual": "Yearly" })[m[2]]} · next: ${m[3]}`],
    [/^(.*)\/10 · (\d+) (recenzie|recenzii)$/, (m) => `${m[1]}/10 · ${m[2]} review${m[2] === "1" ? "" : "s"}`],
    [/^(\d+) (recenzie ascunsă|recenzii ascunse)$/, (m) => `${m[1]} hidden review${m[1] === "1" ? "" : "s"}`],
    [/^sub (\d+) ani$/, (m) => `under ${m[1]}`],
    [/^Taxe suplimentare: (.*)$/, (m) => `Extra fees: ${m[1]}`],
    [/^Ocupat din calendarul Booking \/ Airbnb, (.*) – (.*)\. Detaliile rezervării sunt în Booking sau Airbnb\.$/, (m) => `Taken in the Booking / Airbnb calendar, ${m[1]} – ${m[2]}. The booking details are in Booking or Airbnb.`],
    [/^Închis de tine, (.*) – (.*?)( \((.*)\))?\.$/, (m) => `Closed by you, ${m[1]} – ${m[2]}${m[4] ? ` (${m[4]})` : ""}.`],
    [/^Liber( · (\d+) lei \/ noapte)?\.$/, (m) => `Free${m[2] ? ` · ${m[2]} lei / night` : ""}.`],
    [/^(Tot azi|Azi) pleacă (.*) \((GF-\w+)\)\.$/, (m) => `${m[1] === "Tot azi" ? "Also today" : "Today"} ${m[2]} checks out (${m[3]}).`],
    [/^(\d+) de confirmat\. (\d+) programări de azi înainte\.$/, (m) => `${m[1]} to confirm. ${m[2]} bookings from today on.`],
    [/^(Spa|Fitness) · (.*) · (.*) · (\d+) (persoană|persoane)$/, (m) => `${m[1]} · ${m[2].replace("toată ziua", "all day")} · ${m[3]} · ${m[4]} ${m[4] === "1" ? "person" : "people"}`],
    [/^(.*) lei$/, (m) => /^[\d.,\s]+$/.test(m[1]) ? `${m[1]} lei` : null],
  ];
  const tr = (s) => {
    if (!s) return s;
    const t = s.trim();
    if (!t) return s;
    if (D[t]) return s.replace(t, D[t]);
    for (const [re, fn] of P) { const m = t.match(re); if (m) { const r = fn(m); if (r) return s.replace(t, r); } }
    return s;
  };
  const ATTR = ["placeholder", "aria-label", "title"];
  const walk = (root) => {
    if (root.nodeType === 3) { const v = tr(root.nodeValue); if (v !== root.nodeValue) root.nodeValue = v; return; }
    if (root.nodeType !== 1) return;
    for (const a of ATTR) if (root.hasAttribute?.(a)) { const v = tr(root.getAttribute(a)); if (v !== root.getAttribute(a)) root.setAttribute(a, v); }
    if (root.tagName === "TEXTAREA" || root.tagName === "SCRIPT" || root.tagName === "STYLE") return;
    for (const c of root.childNodes) walk(c);
  };
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") { walk(m.target); continue; }
      m.addedNodes.forEach(walk);
    }
  });
  const start = () => { document.title = tr(document.title); walk(document.body); obs.observe(document.body, { childList: true, subtree: true, characterData: true }); };
  if (document.body) start(); else document.addEventListener("DOMContentLoaded", start);
  const al = window.alert.bind(window), cf = window.confirm.bind(window);
  window.alert = (m) => al(tr(String(m)));
  window.confirm = (m) => cf(tr(String(m)));
})();
