import { Suspense } from "react";
import { RouterProvider } from "react-router-dom";
import { router } from "./router";

function App() {
  return (
    <Suspense
      fallback={
        <div className="loading" role="status" aria-live="polite">
          正在加载应用…
        </div>
      }
    >
      <RouterProvider router={router} />
    </Suspense>
  );
}

export default App;
