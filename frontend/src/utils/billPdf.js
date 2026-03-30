import axios from "axios";

const PROFILE_BILL_API = `${import.meta.env.VITE_API_BASE_URL}/user/profile/bill`;

const parseFileName = (contentDisposition) => {
  const value = String(contentDisposition || "");
  const utfMatch = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    return decodeURIComponent(utfMatch[1]);
  }

  const plainMatch = value.match(/filename="?([^"]+)"?/i);
  if (plainMatch?.[1]) {
    return plainMatch[1];
  }

  return "NEC-Pre-Conference-Payment-Bill.pdf";
};

const extractErrorMessage = async (error) => {
  const blob = error?.response?.data;

  if (blob instanceof Blob) {
    try {
      const text = await blob.text();
      const parsed = JSON.parse(text);
      return parsed?.message || "Unable to download the payment bill";
    } catch {
      return "Unable to download the payment bill";
    }
  }

  return error?.response?.data?.message || error?.message || "Unable to download the payment bill";
};

const downloadBlob = (blob, fileName) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
};

export const downloadBillPdf = async ({ profile, historyItem }) => {
  if (!historyItem || !historyItem.billEligible) {
    throw new Error("Bill is available only after payment is completed");
  }

  try {
    const response = await axios.get(PROFILE_BILL_API, {
      params: {
        email: profile?.email || undefined,
        userId: profile?.id || undefined,
        historyId: historyItem?.id || undefined,
        sequence: historyItem?.sequence || undefined,
        transactionId: historyItem?.transactionId || undefined,
        paymentId: historyItem?.paymentId || undefined,
        orderId: historyItem?.orderId || undefined,
        registrationId: historyItem?.registrationId || undefined,
      },
      responseType: "blob",
    });

    const fileName = parseFileName(response.headers?.["content-disposition"]);
    const blob = new Blob([response.data], { type: "application/pdf" });
    downloadBlob(blob, fileName);
    return true;
  } catch (error) {
    throw new Error(await extractErrorMessage(error));
  }
};
