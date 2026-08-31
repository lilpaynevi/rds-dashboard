import axios from "axios";

/**
 * URL de l'API.
 *
 * Vite ne remplace `import.meta.env.VITE_*` qu'à la COMPILATION, et n'expose au
 * client que les variables portant ce préfixe. Une valeur écrite en dur ici
 * part donc telle quelle dans le bundle : le tableau de bord déployé appelait
 * `http://localhost:8083`, c'est-à-dire la machine du visiteur.
 *
 * Le repli sur localhost couvre le développement sans `.env`, ce qui évite de
 * recommenter la ligne — c'est précisément ce qui a figé la valeur ici.
 *
 * La barre finale est retirée : `.env` porte `https://api.rdsconnect.site/`,
 * alors qu'axios préfixe déjà les chemins par `/` et que les URL de médias sont
 * concaténées à la main (`baseURL + item.s3Url`). Sans ce nettoyage, les
 * requêtes partaient sur `https://api.rdsconnect.site//playlists/me`.
 */
const rawBaseURL =
  import.meta.env.VITE_BASE_API_URL ?? "http://localhost:8083";

export const baseURL = String(rawBaseURL).replace(/\/+$/, "");

// Trace de développement uniquement : `import.meta.env.DEV` est remplacé par
// `false` au build, et le bloc disparaît du bundle de production.
if (import.meta.env.DEV) {
  console.log("🚀 ~ baseURL:", baseURL);
}

const api = axios.create({
  baseURL,
  timeout: 10000,
  headers: {
    "Content-Type": "application/json",
    "ngrok-skip-browser-warning": "69420",
  },
});

export const apiImage = axios.create({
  baseURL,
  timeout: 10000,
  headers: {
    "Content-Type": "multipart/form-data",
  },
});

export const getToken = async () => {
  try {
    if (typeof window === "undefined") {
      console.warn(
        "L'environnement n'a pas d'accès à window. AsyncStorage non disponible.",
      );
      return null;
    }

    const token = localStorage.getItem("authToken");
    return token;
  } catch (error) {
    console.error("Erreur lors de la récupération du token:", error);
    return null;
  }
};

api.interceptors.request.use(
  async (config) => {
    const token = await getToken();

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

apiImage.interceptors.request.use(
  async (config) => {
    const token = await getToken();

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => {
    return Promise.reject(error);
  },
);

export default api;
