"use client";

import { AddDoctorButton } from "@/components/doctors/add-doctor";
import { DoctorDirectory } from "@/components/doctors/doctor-directory";
import { PageHeader } from "@/components/ui/misc";
import { useAuth } from "@/components/auth-provider";

export default function DoctorsPage() {
  const { me } = useAuth();
  return (
    <div>
      <PageHeader
        title="Doctors"
        description={me?.role === "ADMIN" ? "All NPP and Rare Disease doctors, synced from Google Sheets or added here." : "Doctors in your department, synced from Google Sheets or added here."}
        actions={<AddDoctorButton />}
      />
      <DoctorDirectory />
    </div>
  );
}
