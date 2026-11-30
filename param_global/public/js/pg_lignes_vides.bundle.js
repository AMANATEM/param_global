// Lignes vides en FIN de grille retirées à l'enregistrement — tous les documents.
//
// Le geste de saisie (Entrée → ligne suivante) laisse presque toujours une ou
// plusieurs lignes blanches en bas de la grille. Elles sont retirées juste
// avant l'enregistrement, EN PARTANT DE LA FIN : on s'arrête à la première
// ligne qui porte quelque chose. Une ligne vide au MILIEU reste à sa place.
//
// « Vide » = TOUS les champs que l'on remplit à la main sont vides. Un seul
// champ saisi suffit à garder la ligne. Ne comptent PAS, parce qu'ils se
// remplissent tout seuls sur une ligne neuve :
//   - le dépôt (Link Warehouse), recopié depuis l'en-tête ;
//   - les cases à cocher (drapeaux posés par les scripts : ligne_manuelle…) ;
//   - une valeur égale au défaut du champ, et une quantité de 1 (pré-remplie
//     par plusieurs grilles).
// Les champs examinés sont les COLONNES AFFICHÉES de la grille, plus la
// désignation d'une ligne manuelle : ce que l'utilisateur voit et peut saisir.
//
// Garde-fous :
//   - brouillon seulement (docstatus 0) — rien ne bouge sur un document validé ;
//   - grilles affichées seulement : une table masquée (packed_items…) n'est
//     jamais touchée, ses lignes étant posées par le système ;
//   - table OBLIGATOIRE entièrement vide : une ligne est gardée, pour que le
//     message natif « champ obligatoire » s'affiche au lieu d'un document
//     enregistré sans ligne.
//
// Posé sur Form.prototype.validate_and_save, point de passage unique de
// « Enregistrer » et « Valider », AVANT les scripts `validate` des apps : ceux-ci
// ne voient donc jamais la ligne blanche.
(function () {
	if (!frappe.ui.form.Form || frappe.ui.form.Form.prototype.__pg_lignes_vides) return;

	const CHAMPS_EN_PLUS = ["designation_manuelle"];
	const TYPES_IGNORES = ["Check", "Button", "HTML", "Image", "Section Break", "Column Break"];
	const NUMERIQUES = ["Int", "Float", "Currency", "Percent"];

	function champs_examines(grille, meta_enfant) {
		const vus = new Set();
		const champs = [];
		const ajouter = (df) => {
			if (!df || !df.fieldname || vus.has(df.fieldname)) return;
			if (TYPES_IGNORES.includes(df.fieldtype)) return;
			if (df.fieldtype === "Link" && df.options === "Warehouse") return;
			vus.add(df.fieldname);
			champs.push(df);
		};
		let colonnes = [];
		try {
			if (!grille.visible_columns || !grille.visible_columns.length) {
				grille.setup_visible_columns();
			}
			colonnes = (grille.visible_columns || []).map((c) => c[0]);
		} catch (e) {
			colonnes = [];
		}
		if (!colonnes.length)
			colonnes = (meta_enfant.fields || []).filter((df) => df.in_list_view);
		colonnes.forEach(ajouter);
		CHAMPS_EN_PLUS.forEach((f) =>
			ajouter(meta_enfant.fields.find((df) => df.fieldname === f))
		);
		return champs;
	}

	function est_rempli(ligne, df) {
		const v = ligne[df.fieldname];
		if (v === undefined || v === null || v === "") return false;
		if (NUMERIQUES.includes(df.fieldtype)) {
			const n = flt(v);
			if (n === 0) return false;
			if (
				df.default !== undefined &&
				df.default !== null &&
				df.default !== "" &&
				n === flt(df.default)
			)
				return false;
			if (df.fieldname === "qty" && n === 1) return false;
			return true;
		}
		if (typeof v === "string" && !v.trim()) return false;
		if (df.default && String(v) === String(df.default)) return false;
		return true;
	}

	function retirer_lignes_vides(frm) {
		if (!frm || !frm.doc || frm.doc.docstatus !== 0) return;
		(frm.meta.fields || []).forEach((df_table) => {
			if (df_table.fieldtype !== "Table") return;
			const champ = frm.fields_dict[df_table.fieldname];
			const grille = champ && champ.grid;
			// « Affichée » au sens du formulaire (disp_status), et non `:visible` :
			// enregistrer depuis un autre onglet (Ctrl+S sur « Observation ») ne
			// doit pas sauter le nettoyage. Une table masquée par depends_on, par
			// `toggle_display` ou en lecture seule n'est jamais touchée.
			const df_courant = champ.df || df_table;
			if (!grille || df_courant.hidden || df_courant.read_only) return;
			if (champ.disp_status && champ.disp_status !== "Write") return;

			const lignes = frm.doc[df_table.fieldname] || [];
			if (!lignes.length) return;
			const meta_enfant = frappe.get_meta(df_table.options);
			if (!meta_enfant) return;
			const champs = champs_examines(grille, meta_enfant);
			if (!champs.length) return;

			const vide = (ligne) => !champs.some((df) => est_rempli(ligne, df));
			const a_retirer = [];
			for (let i = lignes.length - 1; i >= 0; i--) {
				if (!vide(lignes[i])) break;
				a_retirer.push(lignes[i]);
			}
			if (!a_retirer.length) return;
			// Table obligatoire entièrement vide : on en garde une.
			if (a_retirer.length === lignes.length && df_table.reqd) a_retirer.pop();
			if (!a_retirer.length) return;

			a_retirer.forEach((l) => frappe.model.clear_doc(l.doctype, l.name));
			frm.refresh_field(df_table.fieldname);
		});
	}

	const origine = frappe.ui.form.Form.prototype.validate_and_save;
	frappe.ui.form.Form.prototype.validate_and_save = function (save_action) {
		if (save_action !== "Update" && save_action !== "Cancel") {
			try {
				retirer_lignes_vides(this);
			} catch (e) {
				// Jamais bloquant : au pire la ligne blanche reste, comme avant.
				console.warn("pg_lignes_vides :", e);
			}
		}
		return origine.apply(this, arguments);
	};
	frappe.ui.form.Form.prototype.__pg_lignes_vides = true;
	frappe.pg_lignes_vides = { retirer: retirer_lignes_vides };
})();
