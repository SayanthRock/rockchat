package com.sayanthrock.rockchat.data.local

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import com.sayanthrock.rockchat.data.Message
import com.sayanthrock.rockchat.data.Room as ChatRoom
import kotlinx.coroutines.flow.Flow

/** Local cache only — Firestore stays the source of truth (web sync). */

@Entity(tableName = "cached_rooms")
data class CachedRoom(
    @PrimaryKey val id: String,
    val type: String,
    val title: String,
    val membersCsv: String,
    val lastMessage: String,
    val lastAtMillis: Long
) {
    companion object {
        fun from(r: ChatRoom) = CachedRoom(
            r.id, r.type, r.title, r.members.joinToString(","), r.lastMessage, r.lastAtMillis
        )
    }
}

@Entity(tableName = "cached_messages", primaryKeys = ["roomId", "id"])
data class CachedMessage(
    val roomId: String,
    val id: String,
    val text: String,
    val senderId: String,
    val senderName: String,
    val createdAtMillis: Long,
    val deletedEveryone: Boolean
) {
    companion object {
        fun from(m: Message) = CachedMessage(
            m.roomId, m.id, if (m.deletedEveryone) "" else m.text,
            m.senderId, m.senderName, m.createdAtMillis, m.deletedEveryone
        )
    }
}

@Dao
interface CacheDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRooms(rooms: List<CachedRoom>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMessages(messages: List<CachedMessage>)

    @Query("SELECT * FROM cached_rooms ORDER BY lastAtMillis DESC")
    fun observeRooms(): Flow<List<CachedRoom>>

    @Query(
        "SELECT * FROM cached_messages WHERE roomId = :roomId " +
            "ORDER BY createdAtMillis DESC LIMIT :limit"
    )
    suspend fun latestMessages(roomId: String, limit: Int = 100): List<CachedMessage>

    /** Keeps only the newest [keep] cached messages per room. */
    @Query(
        "DELETE FROM cached_messages WHERE roomId = :roomId AND id NOT IN " +
            "(SELECT id FROM cached_messages WHERE roomId = :roomId " +
            "ORDER BY createdAtMillis DESC LIMIT :keep)"
    )
    suspend fun trimMessages(roomId: String, keep: Int = 200)

    @Query("DELETE FROM cached_rooms")
    suspend fun clearRooms()

    @Query("DELETE FROM cached_messages")
    suspend fun clearMessages()
}

@Database(entities = [CachedRoom::class, CachedMessage::class], version = 1, exportSchema = false)
abstract class RockChatDatabase : RoomDatabase() {
    abstract fun cacheDao(): CacheDao
}
