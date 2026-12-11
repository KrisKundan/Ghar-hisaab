"use client";
import * as React from "react";
import Detail from "./detail";

export default function Page() {
  return (
    <React.Suspense>
      <Detail />
    </React.Suspense>
  );
}
