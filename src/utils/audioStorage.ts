function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("meeting-assistant", 1);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains("audio")) {
        database.createObjectStore("audio");
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveMeetingAudio(
  meetingId: string,
  file: File,
): Promise<void> {
  const database = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction("audio", "readwrite");

      transaction.objectStore("audio").put(file, meetingId);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}

export async function loadMeetingAudio(
  meetingId: string,
): Promise<File | null> {
  const database = await openDatabase();

  try {
    return await new Promise<File | null>((resolve, reject) => {
      const transaction = database.transaction("audio", "readonly");
      const request = transaction.objectStore("audio").get(meetingId);

      transaction.oncomplete = () => {
        const file = request.result;

        resolve(file instanceof File ? file : null);
      };

      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    database.close();
  }
}