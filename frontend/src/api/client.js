import axios from "axios";

// In dev, the frontend (Vite) and backend (uvicorn) run as separate servers, so
// this must point at the backend's port directly. In the packaged .exe, FastAPI
// serves this built frontend itself, so requests should just go to the same
// origin ("" = relative).
const baseURL = import.meta.env.DEV ? "http://127.0.0.1:8059" : "";

const client = axios.create({
  baseURL,
});

client.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

client.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || "";
    if (status === 401 && !url.includes("/api/auth/login")) {
      localStorage.removeItem("token");
      if (window.location.pathname !== "/login") {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

export default client;
